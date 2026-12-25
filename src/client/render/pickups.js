// 随机道具绘制：彩色圆牌加图标，快消失时闪烁。
import { ITEM_RADIUS } from '../../config/items.js';
import { TICK_HZ } from '../../config/constants.js';
import { circle, drawHeart, poly, ring } from './primitives.js';

const BLINK_TICKS = 2 * TICK_HZ;

export const ITEM_COLORS = Object.freeze({
  heal: '#63ed91',
  shield: '#56caff',
  haste: '#35f6e4',
  power: '#ff8a3c',
  star: '#ffe14d',
});

const STAR_POINTS = Array.from({ length: 10 }, (_, i) => {
  const angle = -Math.PI / 2 + (i * Math.PI) / 5;
  const r = i % 2 ? 4.6 : 11;
  return [Math.cos(angle) * r, Math.sin(angle) * r];
}).flat();

const ICONS = {
  heal: (ctx, color) => drawHeart(ctx, 0, 1, 10, color),
  shield: (ctx, color) => poly(ctx, color, -9, -9, 0, -12, 9, -9, 8, 3, 0, 12, -8, 3),
  haste: (ctx, color) => {
    poly(ctx, color, -10, -8, -1, 0, -10, 8);
    poly(ctx, color, 1, -8, 10, 0, 1, 8);
  },
  power: (ctx, color) => poly(ctx, color, 3, -12, -8, 2, -1, 2, -3, 12, 8, -3, 1, -3),
  star: (ctx, color) => poly(ctx, color, STAR_POINTS),
};

export function drawPickup(ctx, pickup, tick) {
  const age = tick - pickup.born;
  const left = pickup.life - age;
  if (left < BLINK_TICKS && Math.floor(left / 12) % 2) return;
  const color = ITEM_COLORS[pickup.kind];
  const scale = Math.min(1, age / 18) * (1 + 0.06 * Math.sin(age / 14));
  ctx.save();
  ctx.translate(pickup.x, pickup.y);
  ctx.scale(scale, scale);
  circle(ctx, 0, 0, ITEM_RADIUS, '#15161a');
  ring(ctx, 0, 0, ITEM_RADIUS, color, 3);
  ICONS[pickup.kind](ctx, color);
  ctx.restore();
}
