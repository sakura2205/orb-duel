// 魅心（charm）引擎插件：魅惑、心结陷阱与心碎。
// 等价基线 src/skills/charm.js：冷却 900 tick 施放魅惑（300 tick 追击 1.35 倍速）；
// 魅惑结束（到期/任一方阵亡）在断魅处留下心结陷阱（720 tick），
// 远离过陷阱的球回心可被反向魅惑（144 tick）；心碎打断魅惑并结算
// 22 + floor(shield×0.6) 伤害（hurt 通道），引力球被心碎通知 orbit +210。
// 契约 helper：模块级导出 processCharms（全局相位 10）与 heartbreakPair（碰撞管线调用）。
import { launchAngle, advanceShot } from '../rules/ballistics.js';
import { CHARM_CHASE_PACE } from '../../config/balance.js';

const LOVE_DELAY = 900;
const HEART_POWER = 22;
const HEART_LIFE = 300;
const TRAP_LIFE = 720;
const TRAP_RADIUS = 58;
const RETURN_LIFE = 144;

// 基线对齐导出（场景转录与测试使用）
export const loveDelay = LOVE_DELAY;
export const heartLife = HEART_LIFE;

/** 魅惑是否处于激活态。 */
function isCharmed(ball, tick) {
  return ball.charmUntil > tick && ball.charmerId != null;
}

/**
 * 全局相位 10（等价基线 charms()）：
 * ① 魅惑过期（到期/任一方阵亡）→ 双方存活时在断魅处放置心结陷阱；
 * ② 心结陷阱结算（远离过陷阱的球回心被反向魅惑，一次只回一个）；
 * ③ 魅心施法（冷却满后爱心弹命中后魅惑）。
 */
export function processCharms(ctx) {
  const { state } = ctx;
  const tick = state.tick;
  // ① 过期与心结放置：魅惑激活中且（到期 / 任一方阵亡）时解除
  for (const t of state.balls) {
    if (t.charmerId == null) continue;
    const charmer = ctx.ballById(t.charmerId);
    const expired = t.charmUntil <= tick;
    const anyDead = !t.alive || t.hp <= 0 || !charmer || !charmer.alive || charmer.hp <= 0;
    if (!expired && !anyDead) continue;
    if (!anyDead) {
      // 双方存活且到期：魅惑者获得心结陷阱（在被魅者最后位置）
      ctx.spawnEntity('heartTraps', {
        kind: 'heartTrap',
        ownerId: charmer.id,
        x: t.x,
        y: t.y,
        untilTick: tick + TRAP_LIFE,
        awayIds: {},
      });
    }
    t.charmerId = null;
    t.charmUntil = -1;
  }
  // ② 心结陷阱结算
  for (const trap of [...state.entities.heartTraps]) {
    if (tick >= trap.untilTick) {
      ctx.destroyEntity(trap, { silent: true });
      continue;
    }
    const p = ctx.ballById(trap.ownerId);
    if (!p || !p.alive) {
      ctx.destroyEntity(trap, { silent: true });
      continue;
    }
    for (const t of state.balls) {
      if (t.factionId === p.factionId || !t.alive) continue;
      const away = Math.hypot(t.x - trap.x, t.y - trap.y) > TRAP_RADIUS;
      if (away) {
        trap.awayIds[t.id] = true;
      } else if (trap.awayIds[t.id]
        && t.grappledById == null && t.grappleTargetId == null
        && t.frozenTicks <= 0 && !isCharmed(t, tick)) {
        // 回心：反向魅惑（陷阱销毁）
        t.charmerId = p.id;
        t.charmUntil = tick + RETURN_LIFE;
        ctx.destroyEntity(trap, { silent: true });
        ctx.emit('charm_trap_trigger', {
          targetId: t.id,
          eid: trap.eid,
          durationTicks: RETURN_LIFE,
        });
        break;
      }
    }
  }
  // ③ 魅心施法
  for (const p of state.balls) {
    if (p.roleKey !== 'charm' || !p.alive) continue;
    const rs = p.roleState;
    const eligible = t => t.factionId !== p.factionId && t.alive && t.grappleTargetId == null
      && t.grappledById == null && t.frozenTicks <= 0 && !isCharmed(t, tick);
    if (p.frozenTicks <= 0 && p.grappledById == null && (rs.waitLove += ctx.cooldownStep(p)) >= LOVE_DELAY) {
      const choices = state.balls.filter(eligible);
      if (choices.length) {
        const angle = launchAngle(ctx, p, ctx.pickRandom(choices), 700, 0.11);
        rs.heart = { x: p.x, y: p.y, vx: Math.cos(angle) * 700 / 120, vy: Math.sin(angle) * 700 / 120, left: 300 };
        rs.waitLove = 0;
      }
    }
    const heart = rs.heart;
    if (!heart) continue;
    advanceShot(heart, state);
    const target = state.balls.find(t => eligible(t) && Math.hypot(t.x - heart.x, t.y - heart.y) <= 43);
    if (--heart.left <= 0 || target) rs.heart = null;
    if (!target) continue;
    target.charmerId = p.id;
    target.charmUntil = tick + HEART_LIFE;
    rs.lastAt = tick;
    ctx.emit('charm_cast', {
      ballId: p.id,
      targetId: target.id,
      durationTicks: HEART_LIFE,
      speedMultiplier: CHARM_CHASE_PACE,
    });
  }
}

/**
 * 心碎判定（等价基线 heartbreak(a, b)；由碰撞管线 clash / 冻结分支调用）。
 * 任一方正被对方魅惑 → 解除魅惑并结算心碎伤害（双方都魅惑时随机先手）。
 * 返回是否发生心碎（调用方据此中止后续钳制分支）。
 */
export function heartbreakPair(ctx, a, b) {
  const tick = ctx.tick;
  const mutual = isCharmed(a, tick) && a.charmerId === b.id
    && isCharmed(b, tick) && b.charmerId === a.id;
  const order = mutual && ctx.rng.next() < 0.5 ? [b, a] : [a, b];
  let hit = false;
  for (const t of order) {
    const p = t === a ? b : a;
    if (!isCharmed(t, tick) || t.charmerId !== p.id) continue;
    // 解除魅惑（无论后续是否结算伤害）
    t.charmerId = null;
    t.charmUntil = -1;
    if (!p.alive || p.hp <= 0 || !t.alive || t.hp <= 0 || p.frozenTicks > 0) continue;
    hit = true;
    const shieldRatioDamage = Math.floor(t.shield * 0.6);
    const dealt = ctx.applyDamage(t, HEART_POWER + shieldRatioDamage, {
      source: p,
      kind: 'charm_heartbreak',
    });
    // 引力通知：引力球被心碎 → 黑洞轨道 +210（等价基线 t.v === 8）
    if (t.roleKey === 'gravity') {
      t.roleState.orbit = (t.roleState.orbit ?? 0) + 210;
    }
    ctx.emit('charm_heartbreak', {
      sourceId: p.id,
      targetId: t.id,
      damage: dealt,
      shieldRatioDamage,
    });
  }
  return hit;
}

export const charmPlugin = {
  roleKey: 'charm',
  initRoleState() {
    return { waitLove: 0, lastAt: -1 };
  },
  onTick() {},
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated() {},
  getTelemetry(ball) {
    return {
      kind: 'charm',
      castTicksRemaining: Math.max(0, LOVE_DELAY - (ball.roleState.waitLove ?? 0)),
      paused: ball.grappledById != null || ball.frozenTicks > 0,
    };
  },
  tickOrder: 10,
};
