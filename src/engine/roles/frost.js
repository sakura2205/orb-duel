// 霜法（frost）引擎插件：冰晶蓄力、寒气叠加与冻结。
// 等价基线 src/skills/frost.js（视觉/音效省略）：
// - 契约 helper：模块级导出 processFrozen（全局相位 60，先于本插件 onTick）——
//   等价基线 frost() 前半：遍历全部存活球做 frozenTicks 倒计时（唯一倒计时语义的引擎字段）；
//   归零解冻时按序结算：引力球 orbit +60（等价基线 v===8 → orbit += 60）→
//   碎冰伤害 31 + 破裂(fractured) 7 + 低血(≤60) 1（frost_shatter 通道，来源为 freezeCasterId，
//   施法者阵亡仍结算——等价基线 hurt 不检查来源存活）→ 清 fractured。
// - onTick 只做施法：非冻结蓄力（515 tick 满；被咬合 +0.125/tick 慢充，等价基线 held 分支），
//   满充且未被咬合时向最近存活球发射追踪冰晶（frost_lance）。本 tick 刚解冻的球不蓄力
//   （等价基线主循环 frozen 分支 continue——thawedTick 标记补齐跨相位时序）。
// - 冰晶为 entities.shards 中 kind 'lance' 的投射物：管线 fly 跳过，由本插件推进——
//   由数组序最后的存活霜法球在 onTick 统一推进一次（等价基线 shards 循环位于主循环之后）：
//   每 tick 朝目标移动 6px；目标/施法者阵亡即消散；命中未冻结球叠 1 层寒气（frost_chill），
//   第 3 层冻结 180 tick（frost_freeze：chill 清零、记录 freezeCasterId、清轨迹、释放咬人目标）。
// - 冻结/寒气为引擎级字段（frozenTicks/fractured/freezeCasterId/chill），不进 roleState；
//   碰撞碎裂（frozenTicks 置 1 + fractured）由引擎碰撞管线负责。
import { BALL_RADIUS } from '../../config/constants.js';

const CHARGE_DELAY_TICKS = 515;
const CHARGE_HELD_RATE = 0.125;
const SHATTER_DAMAGE = 31;
const SHATTER_FRACTURED_BONUS = 7;
const SHATTER_LOW_HP_THRESHOLD = 60;
const SHATTER_LOW_HP_BONUS = 1;
const FREEZE_TICKS = 180;
const CHILL_STACKS_TO_FREEZE = 3;
const LANCE_STEP_PER_TICK = 6;
const LANCE_HIT_RANGE = BALL_RADIUS + 8;

/** 存活判断（等价基线 hp 真值）。 */
function isLiving(ball) {
  return ball.alive && ball.hp > 0;
}

/** 是否为数组序最后的存活霜法球（冰晶全局推进的唯一执行者）。 */
function isLastAliveFrost(ball, state) {
  let last = null;
  for (const other of state.balls) {
    if (other.alive && other.roleKey === 'frost') last = other;
  }
  return last === ball;
}

/**
 * 解冻结算（等价基线 --b.frozen 归零分支）。
 * 顺序严格等价：引力轨道 +60 → 碎冰伤害 → 清 fractured。
 */
function thawBall(ctx, ball) {
  const tick = ctx.tick;
  // 引力通知：解冻的引力球轨道 +60（跨角色直改 roleState，等价基线写法）
  if (ball.roleKey === 'gravity') {
    ball.roleState.orbit = (ball.roleState.orbit ?? 0) + 60;
  }
  // 霜法自身解冻当 tick 不蓄力（等价基线 frozen 分支 continue）
  if (ball.roleKey === 'frost') {
    ball.roleState.thawedTick = tick;
  }
  const caster = ball.freezeCasterId != null ? ctx.ballById(ball.freezeCasterId) : null;
  const fracturedBonus = ball.fractured === true;
  const lowHpBonus = ball.hp <= SHATTER_LOW_HP_THRESHOLD ? SHATTER_LOW_HP_BONUS : 0;
  const dealt = ctx.applyDamage(
    ball,
    SHATTER_DAMAGE + (fracturedBonus ? SHATTER_FRACTURED_BONUS : 0) + lowHpBonus,
    { source: caster, kind: 'frost_shatter' },
  );
  ctx.emit('frost_shatter', {
    ballId: caster ? caster.id : 0,
    targetId: ball.id,
    damage: dealt,
    fracturedBonus,
    lowHpBonus,
  });
  ball.fractured = false;
}

/**
 * 全局相位 60（等价基线 frost() 前半）：全部存活球的冻结倒计时与解冻结算。
 * 由引擎调度表在本插件 onTick 之前调用；每 tick 恰好一次。
 */
export function processFrozen(ctx) {
  for (const ball of ctx.state.balls) {
    if (!isLiving(ball)) continue;
    if (ball.frozenTicks <= 0) continue;
    ball.frozenTicks -= 1;
    if (ball.frozenTicks > 0) continue;
    ball.frozenTicks = 0;
    thawBall(ctx, ball);
  }
}

/**
 * 寒气叠加与冻结（等价基线 shards 循环命中分支：++chill === 3 → 冻结）。
 * 已冻结/阵亡目标空爆（等价基线 !b.hp || b.frozen → continue）。
 */
export function applyChill(ctx, mage, target) {
  if (!isLiving(target) || target.frozenTicks > 0) return;
  target.chill += 1;
  ctx.emit('frost_chill', {
    ballId: mage.id,
    targetId: target.id,
    stacks: target.chill,
    x: target.x,
    y: target.y,
  });
  if (target.chill < CHILL_STACKS_TO_FREEZE) return;
  target.chill = 0;
  target.frozenTicks = FREEZE_TICKS;
  target.freezeCasterId = mage.id;
  target.trail = [];
  // 冻结球正在咬人 → 释放（等价基线 if (b.target) release(b)）
  if (target.grappleTargetId != null) ctx.releaseGrapple(target);
  ctx.emit('trail_reset', { ballId: target.id, reason: 'freeze' });
  ctx.emit('frost_freeze', {
    ballId: mage.id,
    targetId: target.id,
    durationTicks: FREEZE_TICKS,
    chillStacksCleared: CHILL_STACKS_TO_FREEZE,
  });
}

/**
 * 冰晶推进（等价基线 frost() 的 shards 循环）：追踪 → 命中 → 消散判定。
 * 由数组序最后的存活霜法球每 tick 恰好调用一次。
 */
function processLances(ctx) {
  const shards = ctx.state.entities.shards;
  for (let i = shards.length - 1; i >= 0; i--) {
    const shard = shards[i];
    if (shard.kind !== 'lance') continue;
    const mage = ctx.ballById(shard.ownerId);
    const target = shard.targetId != null ? ctx.ballById(shard.targetId) : null;
    // 目标或施法者阵亡：冰晶消散（等价基线 !b.hp || !s.mage.hp）
    if (!mage || !isLiving(mage) || !target || !isLiving(target)) {
      ctx.destroyEntity(shard, { silent: true });
      continue;
    }
    const dx = target.x - shard.x;
    const dy = target.y - shard.y;
    const d = Math.hypot(dx, dy);
    if (d > LANCE_HIT_RANGE) {
      shard.vx = (dx * LANCE_STEP_PER_TICK) / d;
      shard.vy = (dy * LANCE_STEP_PER_TICK) / d;
      shard.x += shard.vx;
      shard.y += shard.vy;
      continue;
    }
    ctx.destroyEntity(shard, { silent: true });
    applyChill(ctx, mage, target);
  }
}

export const frostPlugin = {
  roleKey: 'frost',
  initRoleState(ball) {
    // 防御式：同时原地写入并返回同一对象（当前 spawnBalls 丢弃返回值，范例插件均为 return 风格）
    ball.roleState = { charge: 0, lastAt: -1, thawedTick: -1 };
    return ball.roleState;
  },
  onTick(ball, ctx) {
    const tick = ctx.tick;
    const rs = ball.roleState;
    // 蓄力与施法（等价基线 v===5 分支；本 tick 刚解冻不蓄力）
    if (ball.frozenTicks <= 0 && rs.thawedTick !== tick) {
      rs.charge = Math.min(
        CHARGE_DELAY_TICKS,
        rs.charge + (ball.grappledById != null ? CHARGE_HELD_RATE : 1),
      );
      // 被咬合只充能不放（等价基线 held continue）；无目标时满充保持（等价基线不重置 charge）
      if (ball.grappledById == null && rs.charge >= CHARGE_DELAY_TICKS) {
        const target = ctx.state.balls
          .filter((other) => other !== ball && isLiving(other))
          .sort(
            (a, b) => Math.hypot(a.x - ball.x, a.y - ball.y) - Math.hypot(b.x - ball.x, b.y - ball.y),
          )[0];
        if (target) {
          rs.charge = 0;
          rs.lastAt = tick;
          const angle = Math.atan2(target.y - ball.y, target.x - ball.x);
          const shard = ctx.launchShard(ball, ball, angle, {
            kind: 'lance',
            targetId: target.id,
            speed: LANCE_STEP_PER_TICK * 120,
          });
          ctx.emit('frost_lance', { ballId: ball.id, eid: shard.eid, x: ball.x, y: ball.y });
        }
      }
    }
    // 冰晶推进：数组序最后的存活霜法球统一执行（等价基线 shards 循环时序）
    if (isLastAliveFrost(ball, ctx.state)) {
      processLances(ctx);
    }
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball, ctx) {
    // 末位霜法球阵亡后无人推进冰晶：立即清场（等价基线下一次 frost() 的消散判定）。
    const stillHasFrost = ctx.state.balls.some((b) => b !== ball && b.roleKey === 'frost' && isLiving(b));
    if (stillHasFrost) return;
    for (const shard of [...ctx.state.entities.shards]) {
      if (shard.kind === 'lance') ctx.destroyEntity(shard, { silent: true });
    }
  },
  getTelemetry(ball) {
    return {
      kind: 'frost',
      lanceTicksRemaining: Math.max(0, CHARGE_DELAY_TICKS - (ball.roleState.charge ?? 0)),
      chargingSlow: ball.grappledById != null,
    };
  },
  tickOrder: 60,
};
