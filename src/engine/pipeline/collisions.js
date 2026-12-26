// 碰撞管线（阶段 2.1 引擎内核）。
// resolveCollisions(ctx) 等价复刻基线 resolveCollisions：
// 触摸链（剑客先手 strike → 穿盾削伤 → 瘟疫传播 → 狂战爪击 → 死亡退出 → 冻结碎裂
// → 电火花转移）→ 咬合分支 → 互锁分支 → 冻结分支（推离 + 心碎/盾击/咬合）→ 自由分离 clash
// （心碎 → 盾击（双壁垒随机序）→ 吸血咬合）。
import { BASE_SPEED, COLLISION_LOCK_TICKS } from '../../config/constants.js';
import { COLLISION_CHIP_DAMAGE } from '../../config/balance.js';
import { strike } from '../roles/sword.js';
import { bash } from '../roles/shield.js';
import { bite } from '../roles/vampire.js';
import { heartbreakPair } from '../roles/charm.js';
import { processContactSpread } from '../roles/plague.js';
import { mimicFirstStrike } from '../roles/mimic.js';
import { isAlly } from '../rules/targeting.js';

/** 两球相撞的通知，供画面与音效反馈；队友相撞不扣血，damage 为 0。 */
function reportBump(ctx, a, b, damage) {
  ctx.emit('collision_chip', { aId: a.id, bId: b.id, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, damage });
}

/**
 * 首次接触结算：同一对球每轮重叠只结算一次（touchIds 标记，分离后清除）。
 * 返回 false 表示有一方在触摸链中阵亡（跳过后续钳制分支）。
 */
function resolveTouch(ctx, a, b) {
  if (a.touchIds[b.id]) return false;
  a.touchIds[b.id] = true;
  const { state } = ctx;
  const tick = ctx.tick;
  // ① 先手钩子（touchPriority >= 100，剑客 strike，含模仿剑客）：冻结/咬合/锁定中不出手
  for (const [x, y] of [[a, b], [b, a]]) {
    if (!x.alive || !y.alive) continue;
    if (x.frozenTicks > 0 || x.grappledById != null) continue;
    if (x.lockUntil[y.id] > tick) continue;
    const plugin = state.plugins[x.roleKey];
    if (x.roleKey === 'mimic' && x.roleState?.copiedKey === 'sword') {
      mimicFirstStrike(x, y, ctx);
    } else if (plugin.onBallCollision && (plugin.touchPriority ?? 0) >= 100) {
      plugin.onBallCollision(x, y, ctx);
    }
  }
  // ② 穿盾削伤：双方各 1 点（applyPiercingDamage 绕过护盾与格挡，等价基线 impact 通道）
  for (const x of [a, b]) {
    if (x.alive) ctx.applyPiercingDamage(x, COLLISION_CHIP_DAMAGE);
  }
  if (a.alive && b.alive) reportBump(ctx, a, b, COLLISION_CHIP_DAMAGE);
  // ③ 接触结算：瘟疫第三方传播（等价基线 onContact 前半）+ 狂战爪击钩子（后）
  if (a.alive && b.alive) processContactSpread(ctx, a, b);
  for (const [x, y] of [[a, b], [b, a]]) {
    if (!x.alive || !y.alive) continue;
    const plugin = state.plugins[x.roleKey];
    if (plugin.onBallCollision && (plugin.touchPriority ?? 0) < 100) {
      plugin.onBallCollision(x, y, ctx);
    }
  }
  // ④ 任一方阵亡即退出（咬合释放已由 finalizeDeath 统一处理）
  if (!a.alive || !b.alive) return false;
  // ⑤ 冻结碎裂：被撞的冻结球提前解冻（置 1 tick）并标记碎裂
  for (const x of [a, b]) {
    if (x.frozenTicks > 0) {
      x.frozenTicks = 1;
      x.fractured = true;
    }
  }
  // ⑥ 电火花转移：恰一方带火花时转移给对方（原施法者除外，期限不变）
  const src = a.spark && !b.spark ? a : b.spark && !a.spark ? b : null;
  if (src) {
    const dst = src === a ? b : a;
    // 施法者和施法者的队友接不到自己人的火花
    if (!isAlly(dst, ctx.ballById(src.spark.ownerBallId))) {
      dst.spark = src.spark;
      src.spark = null;
      ctx.emit('lightning_spark_transfer', {
        fromBallId: src.id,
        toBallId: dst.id,
        detonateAtTick: dst.spark.endTick,
      });
    }
  }
  return true;
}

/** 自由 clash：心碎 → 盾击（双壁垒随机先手）→ 吸血咬合，否则弹开。 */
function clash(ctx, a, b) {
  if (heartbreakPair(ctx, a, b)) {
    ctx.separateBalls(a, b);
    return;
  }
  if (a.alive && b.alive) {
    const pair = a.roleKey === 'shield' && b.roleKey === 'shield' && ctx.rng.next() < 0.5
      ? [b, a]
      : [a, b];
    for (const x of pair) {
      if (x.roleKey === 'shield' && a.alive && b.alive) bash(ctx, x, x === a ? b : a);
    }
  }
  if (a.alive && b.alive && (a.roleKey === 'vampire' || b.roleKey === 'vampire')) {
    if (a.roleKey === 'vampire' && (b.roleKey !== 'vampire' || ctx.rng.next() < 0.5)) {
      bite(ctx, a, b);
    } else {
      bite(ctx, b, a);
    }
  } else {
    ctx.separateBalls(a, b);
  }
}

/** 自由重叠：位置各退一半；对方扎根不动时由自己退满。 */
function pushApart(a, b, dx, dy, d) {
  const q = (a.radius + b.radius - d) / 2 / (d || 1);
  const [shareA, shareB] = [b.anchor ? 2 : 1, a.anchor ? 2 : 1];
  a.x -= dx * q * shareA;
  a.y -= dy * q * shareA;
  b.x += dx * q * shareB;
  b.y += dy * q * shareB;
}

/** 被咬住、咬着人或冻住的球不会被队友撞开。 */
const isHeld = (ball) => ball.grappleTargetId != null || ball.grappledById != null || ball.frozenTicks > 0;

/**
 * 结算全部球体两两碰撞（按 slotIndex 升序保证确定性）。
 * 队友之间只弹开，不结算伤害与技能。
 * 分支顺序等价基线：触摸 → 咬合 → 互锁 → 冻结 → 分离 + clash。
 */
export function resolveCollisions(ctx) {
  const { state } = ctx;
  const tick = state.tick;
  for (const a of state.balls) {
    for (const b of state.balls) {
      if (a.slotIndex >= b.slotIndex || !a.alive || !b.alive) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      // 分离过远或任一方虚化：清除本轮触摸标记
      if (d > a.radius + b.radius || a.phaseUntil > tick || b.phaseUntil > tick) {
        delete a.touchIds[b.id];
        continue;
      }
      if (isAlly(a, b)) {
        if (!(a.lockUntil[b.id] > tick) && !isHeld(a) && !isHeld(b)) {
          pushApart(a, b, dx, dy, d);
          ctx.separateBalls(a, b);
          reportBump(ctx, a, b, 0);
        }
        continue;
      }
      if (!resolveTouch(ctx, a, b)) continue;
      // 咬合分支：任一方在咬合中 → 自由一方获得脱身推离（剑客/壁垒可先手反击）
      if (a.grappleTargetId != null || a.grappledById != null
        || b.grappleTargetId != null || b.grappledById != null) {
        const f = (a.grappleTargetId != null || a.grappledById != null) ? b : a;
        if (f.grappleTargetId == null && f.grappledById == null) {
          const victim = f === a ? b : a;
          if (f.frozenTicks <= 0
            && (f.roleKey === 'sword' || f.roleKey === 'shield')
            && !(f.lockUntil[victim.id] > tick)) {
            if (f.roleKey === 'shield') bash(ctx, f, victim);
            f.lockUntil[victim.id] = tick + COLLISION_LOCK_TICKS;
            // bash 击杀后的咬合释放由 finalizeDeath 统一处理
          }
          const sign = f === a ? -1 : 1;
          f.vx = (sign * BASE_SPEED * dx) / (d || 1);
          f.vy = (sign * BASE_SPEED * dy) / (d || 1);
        }
        continue;
      }
      // 互锁分支：锁定窗口内不重复结算（双冻结时不弹开）
      if (a.lockUntil[b.id] > tick) {
        if (a.frozenTicks <= 0 && b.frozenTicks <= 0) ctx.separateBalls(a, b);
        continue;
      }
      // 冻结分支：移动方推离静止方并互设锁，随后可触发心碎/盾击/咬合
      if (a.frozenTicks > 0 || b.frozenTicks > 0) {
        if (a.frozenTicks > 0 && b.frozenTicks > 0) continue;
        const still = a.frozenTicks > 0 ? a : b;
        const moving = still === a ? b : a;
        const angle = Math.atan2(moving.y - still.y, moving.x - still.x);
        moving.vx = BASE_SPEED * Math.cos(angle);
        moving.vy = BASE_SPEED * Math.sin(angle);
        moving.lockUntil[still.id] = tick + COLLISION_LOCK_TICKS;
        still.lockUntil[moving.id] = tick + COLLISION_LOCK_TICKS;
        if (heartbreakPair(ctx, moving, still)) continue;
        if (moving.roleKey === 'shield') bash(ctx, moving, still);
        if (moving.roleKey === 'vampire') bite(ctx, moving, still);
        continue;
      }
      pushApart(a, b, dx, dy, d);
      clash(ctx, a, b);
    }
  }
}
