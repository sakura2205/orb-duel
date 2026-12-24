import { BALL_RADIUS } from '../../config/constants.js';

// 只在出手时采样。随机提前量与散布来自对局种子，飞行中不再读取目标轨迹。
export function launchAngle(ctx, from, target, speed, spread = 0.065) {
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  let flight = Math.hypot(dx, dy) / speed;
  // 直线拦截时间只在发射帧估算，碰墙和变向都能躲开预判。
  for (let i = 0; i < 2; i++) flight = Math.hypot(dx + target.vx * flight, dy + target.vy * flight) / speed;
  const lead = Math.min(1.3, flight) * (0.78 + ctx.rng.next() * 0.36);
  return Math.atan2(dy + target.vy * lead, dx + target.vx * lead)
    + (ctx.rng.next() * 2 - 1) * spread;
}

export function landingPoint(ctx, target, seconds) {
  const lead = seconds * (0.65 + ctx.rng.next() * 0.45);
  const axis = (p, v, size) => Math.max(BALL_RADIUS, Math.min(size - BALL_RADIUS,
    p + v * lead + (ctx.rng.next() - 0.5) * 36));
  return { x: axis(target.x, target.vx, ctx.state.width), y: axis(target.y, target.vy, ctx.state.height) };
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
}
