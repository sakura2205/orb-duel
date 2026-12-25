import { BALL_RADIUS, DT } from '../../config/constants.js';
import { SHIELD_MAX } from '../../config/balance.js';
import { bounceInside } from '../rules/arena.js';
import { dist, nearestEnemies } from '../rules/targeting.js';

const MATURE_GROWTH = 600;
const SKILL_BOOST = 150;
const BURST_DAMAGE = 16;
const LARVA_DAMAGE = 4;
const LARVA_SPEED = 320;
const LARVA_LIFE = 480;
const LARVA_IGNORE_TICKS = 180;
const LARVA_OFFSET = BALL_RADIUS + 14;
const LARVA_DRIFT_INTERVAL = 24;
const STEAL_HEAL_RATIO = 0.4;
const STEAL_SHIELD_RATIO = 0.5;
const BURST_FLASH_TICKS = 42;

function signal(ctx, ball, action, at = ball) {
  ctx.emit('parasite_infest', { ballId: ball.id, action, x: at.x, y: at.y });
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function implant(ctx, ball, target, canSpawnLarva = true) {
  ball.roleState.hosts[target.id] = {
    growth: 0,
    lastShield: target.shield,
    lastCastAt: target.roleState?.lastAt ?? -1,
    lastAge: target.roleState?.age ?? 0,
    born: ctx.tick,
    canSpawnLarva,
  };
}

/**
 * 治疗拦截钩子（由 rules/damage.js 的 healBall 调用）：
 * 若目标被存活的寄生体寄生，窃取 40%（向上取整）治疗给寄生体。
 */
export function interceptParasiteHeal(ctx, target, amount, sourceKind, applyHeal) {
  if (amount <= 0 || sourceKind === 'parasite_siphon') return amount;
  let remaining = amount;
  for (const owner of ctx.state.balls) {
    const isParasite =
      owner.roleKey === 'parasite'
      || (owner.roleKey === 'mimic' && owner.roleState?.copiedKey === 'parasite');
    if (!owner.alive || !isParasite || remaining <= 0) continue;
    const hosts = owner.roleKey === 'mimic' ? owner.roleState?.subState?.hosts : owner.roleState?.hosts;
    if (!hosts?.[target.id]) continue;
    const stolen = Math.min(remaining, Math.max(1, Math.ceil(remaining * STEAL_HEAL_RATIO)));
    remaining -= stolen;
    applyHeal(ctx, owner, stolen, 'parasite_siphon');
    signal(ctx, owner, 'siphon', target);
  }
  return remaining;
}

export const parasitePlugin = {
  roleKey: 'parasite',
  tickOrder: 44,
  initRoleState: () => ({
    hosts: {},
    larvae: [],
    bursts: [],
  }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;
    const { width, height } = state;

    while (rs.bursts.length && tick - rs.bursts[0].tick >= BURST_FLASH_TICKS) {
      rs.bursts.shift();
    }

    // 推进已植入的寄生虫：窃取新增护盾、检测宿主施法加速成长、成熟破体。
    for (const idStr of Object.keys(rs.hosts)) {
      if (!ball.alive) return;
      const host = rs.hosts[idStr];
      const target = ctx.ballById(Number(idStr));
      if (!target?.alive) {
        delete rs.hosts[idStr];
        continue;
      }

      if (target.shield > host.lastShield) {
        const gained = target.shield - host.lastShield;
        const stolen = Math.min(gained, Math.max(1, Math.ceil(gained * STEAL_SHIELD_RATIO)));
        target.shield = Math.max(0, target.shield - stolen);
        ball.shield = Math.min(SHIELD_MAX, ball.shield + stolen);
        signal(ctx, ball, 'siphon', target);
      }
      host.lastShield = target.shield;

      const curLastAt = target.roleState?.lastAt ?? -1;
      const curAge = target.roleState?.age ?? 0;
      const castDetected =
        (curLastAt !== host.lastCastAt && curLastAt > 0)
        || (host.lastAge > 60 && curAge < host.lastAge - 40);
      if (castDetected) {
        host.growth += SKILL_BOOST;
        signal(ctx, ball, 'grow', target);
      }
      host.lastCastAt = curLastAt;
      host.lastAge = curAge;

      host.growth += 1;
      if (host.growth >= MATURE_GROWTH) {
        const shouldSpawnLarva = host.canSpawnLarva !== false;
        delete rs.hosts[idStr];
        rs.bursts.push({ x: target.x, y: target.y, tick });
        ctx.cast(ball);
        signal(ctx, ball, 'burst', target);
        ctx.hit(ball, target, BURST_DAMAGE, { kind: 'parasite_burst', reportHit: true });
        if (!ball.alive) return;
        // 仅本体植入的一代寄生虫破体时弹射离体幼虫；幼虫二次寄生体破体后不再孵化，防止无限循环。
        if (shouldSpawnLarva) {
          const escapeAngle = ctx.rng.next() * Math.PI * 2;
          const spawnX = clamp(target.x + Math.cos(escapeAngle) * LARVA_OFFSET, 14, width - 14);
          const spawnY = clamp(target.y + Math.sin(escapeAngle) * LARVA_OFFSET, 14, height - 14);
          rs.larvae.push({
            x: spawnX,
            y: spawnY,
            vx: Math.cos(escapeAngle) * LARVA_SPEED,
            vy: Math.sin(escapeAngle) * LARVA_SPEED,
            born: tick,
            ignoreId: target.id,
            ignoreUntil: tick + LARVA_IGNORE_TICKS,
            lifeTicks: LARVA_LIFE,
          });
        }
      }
    }

    // 推进破体生成的幼虫：无追踪，纯随机方向高速直飞弹墙 + 随机微摆游走，撞到新宿主即寄生。
    const enemies = nearestEnemies(ball, state);
    for (let i = rs.larvae.length - 1; i >= 0; i--) {
      if (!ball.alive) return;
      const larva = rs.larvae[i];
      if (--larva.lifeTicks <= 0) {
        rs.larvae.splice(i, 1);
        continue;
      }
      if ((tick - larva.born) > 0 && (tick - larva.born) % LARVA_DRIFT_INTERVAL === 0) {
        const curAngle = Math.atan2(larva.vy, larva.vx);
        const nextAngle = curAngle + (ctx.rng.next() - 0.5) * 0.45;
        larva.vx = Math.cos(nextAngle) * LARVA_SPEED;
        larva.vy = Math.sin(nextAngle) * LARVA_SPEED;
      }
      larva.x += larva.vx * DT;
      larva.y += larva.vy * DT;
      if (larva.x < 12 || larva.x > width - 12) {
        larva.x = clamp(larva.x, 12, width - 12);
        larva.vx = -larva.vx;
      }
      if (larva.y < 12 || larva.y > height - 12) {
        larva.y = clamp(larva.y, 12, height - 12);
        larva.vy = -larva.vy;
      }
      bounceInside(state.edges, larva, 12);

      const victim = enemies.find(
        (e) =>
          e.alive
          && e.phaseUntil <= tick
          && (e.id !== larva.ignoreId || tick >= larva.ignoreUntil)
          && dist(larva, e) <= BALL_RADIUS + 12,
      );
      if (victim) {
        rs.larvae.splice(i, 1);
        implant(ctx, ball, victim, false);
        signal(ctx, ball, 'larva', victim);
        ctx.hit(ball, victim, LARVA_DAMAGE, { kind: 'parasite_larva', reportHit: true });
      }
    }
  },
  onWallBounce() { return 0; },
  onBallCollision(ball, other, ctx) {
    if (!other.alive || other.factionId === ball.factionId) return;
    if (!ball.roleState.hosts[other.id]) {
      implant(ctx, ball, other, true);
      signal(ctx, ball, 'implant', other);
    }
  },
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.hosts = {};
    ball.roleState.larvae = [];
    ball.roleState.bursts = [];
  },
  getTelemetry(ball) {
    const rs = ball.roleState;
    const hostList = Object.values(rs.hosts);
    const maxGrowth = hostList.reduce((acc, h) => Math.max(acc, h.growth), 0);
    return {
      kind: 'parasite',
      hosts: hostList.length,
      larvae: rs.larvae.length,
      maxGrowthPct: Math.min(100, Math.round((maxGrowth / MATURE_GROWTH) * 100)),
    };
  },
};
