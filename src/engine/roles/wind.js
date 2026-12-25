// 御风（wind）引擎插件：风轨阵风与猛击。
// 等价基线 src/skills/wind.js：每 9 tick 记录风轨点（cap 24）；充能 360 后，
// 风轨后段点贴近任意存活球（44²）即在其位置施放阵风（无交叉时 720 强制在自身施放）；
// 阵风为扩张风环（半径 +9/tick），环带命中主目标 9 + floor(shield×0.8)、后续 2 +
// floor(shield×0.25)，未冻结/未咬合者被击退 2.5 倍速 60 tick（撞墙结算猛击）。
// 契约 helper：模块级导出 processGusts（全局相位 91）与 applySlam（移动管线调用）。
import { BALL_RADIUS } from '../../config/constants.js';
import { dist } from '../rules/targeting.js';
import { KNOCKBACK_PACE } from '../../config/balance.js';
import { applyImpact } from '../rules/damage.js';

const WIND_COST = 5;
const WAKE_INTERVAL_TICKS = 9;
const WAKE_MAX_POINTS = 24;
const WIND_READY_TICKS = 360;
const WIND_FORCE_TICKS = 720;
const WAKE_CROSS_RANGE_SQ = 44 * 44;
const GUST_EXPAND_PER_TICK = 9;
const GUST_PRIMARY_DAMAGE = 9;
const GUST_SECONDARY_DAMAGE = 2;
const SLAM_PRIMARY_DAMAGE = 9;
const SLAM_SECONDARY_DAMAGE = 2;
const KNOCKBACK_TICKS = 60;

/**
 * 全局相位 91（等价基线 wind() 第二段）：推进全部阵风风环——
 * 半径扩张、环带命中结算（伤害 + 击退）、过期与失效清理。
 */
export function processGusts(ctx) {
  const { state } = ctx;
  for (const gust of [...state.entities.gusts]) {
    const owner = ctx.ballById(gust.ownerId);
    if (!owner || !owner.alive) {
      ctx.destroyEntity(gust, { silent: true });
      continue;
    }
    gust.maxRadius ??= Math.min(300, Math.hypot(state.width, state.height) * 0.42);
    gust.r = Math.min(gust.maxRadius, gust.r + GUST_EXPAND_PER_TICK);
    for (const ball of state.balls) {
      if (!ball.alive || ball.factionId === owner.factionId || gust.hitIds[ball.id]) continue;
      const dx = ball.x - gust.x;
      const dy = ball.y - gust.y;
      const d = dist(ball, gust);
      // 环带判定：内沿留出球径与 16 像素余量（等价基线）
      if (d > gust.maxRadius || d > gust.r + BALL_RADIUS || d < gust.r - BALL_RADIUS - 16) continue;
      gust.hitIds[ball.id] = true;
      const secondary = Object.keys(gust.hitIds).length > 1;
      applyImpact(
        ctx,
        ball,
        secondary
          ? GUST_SECONDARY_DAMAGE + Math.floor(ball.shield * 0.25)
          : GUST_PRIMARY_DAMAGE + Math.floor(ball.shield * 0.8),
        owner,
        { reportHit: true, kind: 'wind_gust' },
      );
      if (!owner.alive) break;
      // 击退：存活且未冻结/未咬合/未咬人中（等价基线）
      if (ball.alive && ball.frozenTicks <= 0
        && ball.grappledById == null && ball.grappleTargetId == null) {
        const angle = Math.atan2(dy, dx);
        ball.vx = 320 * Math.cos(angle);
        ball.vy = 320 * Math.sin(angle);
        ctx.knockback(ball, owner, secondary ? SLAM_SECONDARY_DAMAGE : SLAM_PRIMARY_DAMAGE, KNOCKBACK_TICKS);
      }
    }
    if (gust.r >= gust.maxRadius) {
      ctx.destroyEntity(gust, { silent: true });
    }
  }
}

/**
 * 猛击（等价基线 slam(b)；移动管线在阵风携带球撞墙时调用）。
 * 一次性结算 slam 伤害（impact 通道）并发射 wall_slam 事件。
 */
export function applySlam(ctx, ball, normal) {
  const push = ball.push;
  ball.push = null;
  if (!push) return;
  const pusher = ctx.ballById(push.ownerBallId);
  if (!pusher || !pusher.alive) return;
  applyImpact(ctx, ball, push.slamDamage, pusher, { kind: 'wind_slam' });
  ctx.emit('wind_wall_slam', {
    ballId: ball.id,
    ownerId: pusher.id,
    x: ball.x,
    y: ball.y,
    normalX: normal?.normalX ?? 0,
    normalY: normal?.normalY ?? 0,
    damage: push.slamDamage,
    isPrimary: push.slamDamage === SLAM_PRIMARY_DAMAGE,
  });
}

export const windPlugin = {
  roleKey: 'wind',
  initRoleState() {
    return { wake: [], cool: 0, n: 0, lastAt: -1 };
  },
  onTick(ball, ctx) {
    const { state } = ctx;
    const tick = state.tick;
    const rs = ball.roleState;
    // 被咬合或冻结：风轨清空（等价基线 held/frozen 分支）
    if (ball.grappledById != null || ball.frozenTicks > 0) {
      rs.wake = [];
      return;
    }
    // 每 9 tick 记录风轨点（cap 24）
    if (tick % WAKE_INTERVAL_TICKS === 0) {
      rs.wake.unshift({ x: ball.x, y: ball.y });
      if (rs.wake.length > WAKE_MAX_POINTS) rs.wake.pop();
    }
    rs.cool += ctx.cooldownStep(ball);
    rs.n = Math.min(WIND_COST, Math.floor(rs.cool / 72));
    if (rs.cool < WIND_READY_TICKS) return;
    // 交叉检测：风轨第 3 点起贴近任意其他存活球
    let cross = null;
    for (let i = 0; i < rs.wake.length; i++) {
      if (i < 3) continue;
      const point = rs.wake[i];
      const touched = state.balls.some((t) => t.alive && t.factionId !== ball.factionId
        && (point.x - t.x) ** 2 + (point.y - t.y) ** 2 < WAKE_CROSS_RANGE_SQ);
      if (touched) {
        cross = point;
        break;
      }
    }
    if (!cross && rs.cool < WIND_FORCE_TICKS) return;
    const origin = cross ?? ball;
    rs.cool = 0;
    rs.n = 0;
    rs.wake = [];
    rs.lastAt = tick;
    const gust = ctx.spawnEntity('gusts', {
      kind: 'gust',
      ownerId: ball.id,
      x: origin.x,
      y: origin.y,
      r: 0,
      maxRadius: Math.min(300, Math.hypot(state.width, state.height) * 0.42),
      hitIds: {},
    });
    ctx.emit('wind_gust_burst', {
      ballId: ball.id,
      eid: gust.eid,
      fromWake: cross !== null,
      x: origin.x,
      y: origin.y,
      speedMultiplier: KNOCKBACK_PACE,
      primaryDamage: GUST_PRIMARY_DAMAGE,
    });
  },
  onWallBounce(ball) {
    return ball.roleState.n;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated() {},
  getTelemetry(ball) {
    return {
      kind: 'wind',
      wakeTicksRemaining: Math.max(0, WIND_READY_TICKS - (ball.roleState.cool ?? 0)),
    };
  },
  tickOrder: 90,
};
