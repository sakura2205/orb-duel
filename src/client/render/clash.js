// 小球相撞的反馈：接触点迸出一圈冲击波和火星，两颗球沿撞击方向压扁再弹回。
import { circle, line, ring, TAU } from './primitives.js';

const SPARKS = 8;
const SQUASH = 0.26;

/** 冲击波沿接触面压成椭圆，火星主要向接触面两侧飞。 */
export function drawClash(ctx, { x, y, angle, t, duration }) {
  const p = t / duration;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.globalAlpha = 1 - p;
  ctx.lineCap = 'round';
  circle(ctx, 0, 0, 15 * (1 - p), '#ffffff');
  ctx.save();
  ctx.scale(0.5, 1);
  ring(ctx, 0, 0, 14 + 44 * p, '#fff3c4', 5 * (1 - p) + 1);
  ctx.restore();
  for (let i = 0; i < SPARKS; i++) {
    const a = ((i + 0.5) / SPARKS) * TAU;
    const reach = (16 + 40 * p) * (0.6 + 0.4 * Math.abs(Math.sin(a)));
    line(ctx, Math.cos(a) * reach, Math.sin(a) * reach, Math.cos(a) * (reach + 9), Math.sin(a) * (reach + 9), '#ffe28a', 3);
  }
  ctx.restore();
}

/** 以球心为原点压扁画布；bump 为 null 时不变形。 */
export function squashBody(ctx, bump) {
  if (!bump) return;
  const p = bump.t / bump.duration;
  const depth = SQUASH * (1 - p) * Math.cos(p * Math.PI * 1.5);
  ctx.rotate(bump.angle);
  ctx.scale(1 - depth, 1 + depth * 0.7);
  ctx.rotate(-bump.angle);
}
