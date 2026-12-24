import { BALL_RADIUS } from '../../config/constants.js';
import { nearestEnemies } from '../rules/targeting.js';

const SAMPLE_STEP = 4;
const BASE_DELAY_INDEX = 24;       // 24 * 4 = 96 tick = 0.8s
const STRETCHED_DELAY_INDEX = 48;  // 48 * 4 = 192 tick = 1.6s
const MAX_TRAIL_POINTS = 50;
const STRETCH_TICKS = 480;         // 4.0s
const BACKSTAB_DAMAGE = 9;
const STRETCH_BONUS_DAMAGE = 2;
const SELF_SHADOW_DAMAGE = 3;
const HIT_COOLDOWN = 90;
const HIT_RADIUS = BALL_RADIUS + 18;
const FLASH_TICKS = 36;

function signal(ctx, ball, action, at = ball) {
  ctx.emit('shade_shadow', { ballId: ball.id, action, x: at.x, y: at.y });
}

function recordTrail(trails, idKey, x, y) {
  let list = trails[idKey];
  if (!Array.isArray(list)) {
    list = [];
    trails[idKey] = list;
  }
  list.unshift([Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
  if (list.length > MAX_TRAIL_POINTS) list.length = MAX_TRAIL_POINTS;
  return list;
}

export const shadePlugin = {
  roleKey: 'shade',
  tickOrder: 57,
  initRoleState: () => ({
    age: 0,
    trails: {},
    stretched: {},
    backstabCd: {},
    stepCd: {},
    backstabs: 0,
    flashes: [],
  }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;

    while (rs.flashes.length && tick - rs.flashes[0].tick >= FLASH_TICKS) {
      rs.flashes.shift();
    }

    const enemies = nearestEnemies(ball, state);
    const shouldSample = tick % SAMPLE_STEP === 0;
    const selfKey = String(ball.id);

    if (shouldSample) {
      recordTrail(rs.trails, selfKey, ball.x, ball.y);
      for (const enemy of enemies) {
        if (!enemy.alive) continue;
        recordTrail(rs.trails, String(enemy.id), enemy.x, enemy.y);
      }
    }

    // 清理已过期拉长标记
    for (const [k, until] of Object.entries(rs.stretched)) {
      if (until <= tick) delete rs.stretched[k];
    }

    // 1. 噬影者自身实体影子（延迟 0.8s）：敌人踩中受 3 点伤害，且敌人影子拉长至 1.6s 持续 4s，期间背刺 +2 伤害。
    const selfTrail = rs.trails[selfKey];
    if (Array.isArray(selfTrail) && selfTrail.length >= 6) {
      const tip = selfTrail[Math.min(selfTrail.length - 1, BASE_DELAY_INDEX)];
      for (const enemy of enemies) {
        if (!ball.alive) return;
        if (!enemy.alive || enemy.phaseUntil > tick) continue;
        const eKey = String(enemy.id);
        if ((rs.stepCd[eKey] ?? 0) > tick) continue;
        if (Math.hypot(enemy.x - tip[0], enemy.y - tip[1]) <= HIT_RADIUS) {
          rs.stepCd[eKey] = tick + HIT_COOLDOWN;
          rs.stretched[eKey] = tick + STRETCH_TICKS;
          rs.flashes.push({ kind: 'step', x: tip[0], y: tip[1], targetId: enemy.id, tick });
          ctx.cast(ball);
          signal(ctx, ball, 'step', { x: tip[0], y: tip[1] });
          ctx.hit(ball, enemy, SELF_SHADOW_DAMAGE, { kind: 'shade_step', reportHit: true });
          if (!ball.alive) return;
        }
      }
    }

    // 2. 敌人实体影子（延迟 0.8s，被拉长时延至 1.6s）：噬影者撞中敌人影子隔空对本体造成 9 点（拉长时 11 点）暗影背刺！
    for (const enemy of enemies) {
      if (!ball.alive) return;
      if (!enemy.alive || enemy.phaseUntil > tick) continue;
      const eKey = String(enemy.id);
      if ((rs.backstabCd[eKey] ?? 0) > tick) continue;
      const trail = rs.trails[eKey];
      if (!Array.isArray(trail) || trail.length < 6) continue;

      const isStretched = (rs.stretched[eKey] ?? -1) > tick;
      const tipIndex = Math.min(trail.length - 1, isStretched ? STRETCHED_DELAY_INDEX : BASE_DELAY_INDEX);
      let hitPt = null;

      if (isStretched && trail.length > BASE_DELAY_INDEX) {
        for (let idx = BASE_DELAY_INDEX; idx <= tipIndex; idx += 4) {
          const pt = trail[idx];
          if (Math.hypot(ball.x - pt[0], ball.y - pt[1]) <= HIT_RADIUS) {
            hitPt = pt;
            break;
          }
        }
      }
      if (!hitPt) {
        const tip = trail[tipIndex];
        if (Math.hypot(ball.x - tip[0], ball.y - tip[1]) <= HIT_RADIUS) {
          hitPt = tip;
        }
      }

      if (hitPt) {
        rs.backstabCd[eKey] = tick + HIT_COOLDOWN;
        rs.backstabs += 1;
        const dmg = BACKSTAB_DAMAGE + (isStretched ? STRETCH_BONUS_DAMAGE : 0);
        rs.flashes.push({
          kind: 'backstab',
          x: hitPt[0],
          y: hitPt[1],
          tx: enemy.x,
          ty: enemy.y,
          stretched: isStretched,
          tick,
        });
        ctx.cast(ball);
        signal(ctx, ball, 'backstab', enemy);
        ctx.hit(ball, enemy, dmg, { kind: 'shade_backstab', reportHit: true });
        if (!ball.alive) return;
      }
    }
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.trails = {};
    ball.roleState.stretched = {};
    ball.roleState.flashes = [];
  },
  getTelemetry(ball, ctx) {
    const rs = ball.roleState;
    let stretchedCount = 0;
    for (const until of Object.values(rs.stretched ?? {})) {
      if (until > ctx.tick) stretchedCount += 1;
    }
    return {
      kind: 'shade',
      stretchedCount,
      backstabs: rs.backstabs ?? 0,
      castTicksRemaining: 0,
    };
  },
};
