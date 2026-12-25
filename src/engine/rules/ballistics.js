import { BALL_RADIUS } from '../../config/constants.js';
import { bounceInside, keepInside } from './arena.js';

/** 直线拦截时间（秒）只在发射帧估算，碰墙和变向都能躲开预判。 */
function interceptSeconds(from, target, speed) {
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  let flight = Math.hypot(dx, dy) / speed;
  for (let i = 0; i < 2; i++) flight = Math.hypot(dx + target.vx * flight, dy + target.vy * flight) / speed;
  return flight;
}

// 只在出手时采样。随机提前量与散布来自对局种子，飞行中不再读取目标轨迹。
export function launchAngle(ctx, from, target, speed, spread = 0.065) {
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const lead = Math.min(1.3, interceptSeconds(from, target, speed)) * (0.78 + ctx.rng.next() * 0.36);
  return Math.atan2(dy + target.vy * lead, dx + target.vx * lead)
    + (ctx.rng.next() * 2 - 1) * spread;
}

/** 折返角：只在折返瞬间按随机的三到七成提前量偏向主人的去向，之后直线飞行。 */
export function returnAngle(ctx, from, owner, speed) {
  const lead = interceptSeconds(from, owner, speed) * (0.3 + ctx.rng.next() * 0.4);
  return Math.atan2(owner.y + owner.vy * lead - from.y, owner.x + owner.vx * lead - from.x);
}

export function landingPoint(ctx, target, seconds) {
  const lead = seconds * (0.65 + ctx.rng.next() * 0.45);
  const axis = (p, v, size) => Math.max(BALL_RADIUS, Math.min(size - BALL_RADIUS,
    p + v * lead + (ctx.rng.next() - 0.5) * 36));
  const point = { x: axis(target.x, target.vx, ctx.state.width), y: axis(target.y, target.vy, ctx.state.height) };
  keepInside(ctx.state.edges, point, BALL_RADIUS);
  return point;
}

export function advanceShot(s, state, dt = 1) {
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  if (s.x < 0 || s.x > state.width) {
    s.x = s.x < 0 ? -s.x : 2 * state.width - s.x;
    s.vx *= -1;
  }
  if (s.y < 0 || s.y > state.height) {
    s.y = s.y < 0 ? -s.y : 2 * state.height - s.y;
    s.vy *= -1;
  }
  bounceInside(state.edges, s, 0);
}
