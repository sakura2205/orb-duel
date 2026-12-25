import { chime, noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, line, poly, ring } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const FOOD_POP_TICKS = 18;

/** 食材图标，画在原点附近约 24 像素见方。 */
const FOOD_ICONS = Object.freeze({
  chili(ctx) {
    ctx.beginPath();
    ctx.moveTo(-9, -5);
    ctx.quadraticCurveTo(-2, 12, 12, 7);
    ctx.quadraticCurveTo(5, 2, 1, -9);
    ctx.quadraticCurveTo(-4, -11, -9, -5);
    ctx.fillStyle = '#f0392b';
    ctx.fill();
    line(ctx, -5, -8, -9, -14, '#3fae4d', 3);
    line(ctx, -3, -3, 3, 4, '#ffb3a7', 2);
  },
  fish(ctx) {
    poly(ctx, '#3f8fd6', 6, 0, 15, -8, 13, 0, 15, 8);
    ctx.fillStyle = '#6fc0ff';
    ctx.beginPath();
    ctx.ellipse(-2, 0, 11, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    circle(ctx, -8, -2, 1.8, '#12263a');
    line(ctx, -3, -4, -3, 4, '#3f8fd6', 1.6);
  },
  mushroom(ctx) {
    ctx.fillStyle = '#fff1dc';
    ctx.fillRect(-4, 0, 8, 11);
    ctx.fillStyle = '#b56bd6';
    ctx.beginPath();
    ctx.arc(0, 1, 12, Math.PI, 0);
    ctx.fill();
    circle(ctx, -5, -4, 2.4, '#ffffff');
    circle(ctx, 4, -6, 2, '#ffffff');
  },
});

function drawFood(ctx, kind, x, y, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  FOOD_ICONS[kind](ctx);
  ctx.restore();
}

function drawHat(ctx, sway) {
  ctx.save();
  ctx.translate(0, -27);
  ctx.rotate(sway);
  for (const [x, y, r] of [[-11, -14, 9], [11, -14, 9], [0, -19, 11]]) {
    circle(ctx, x, y, r + 1.5, '#c9b7a4');
    circle(ctx, x, y, r, '#ffffff');
  }
  poly(ctx, '#ffffff', -14, -12, 14, -12, 13, 4, -13, 4);
  poly(ctx, '#ff7a59', -13.4, -2, 13.4, -2, 13, 4, -13, 4);
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'chef',
  palette: ROLE_PALETTE.chef,
  portrait: Object.freeze({ scale: 2.5, offsetX: 160, offsetY: 178 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(700, 460, 0.09, 0.07, 'triangle')]),
    skills: Object.freeze({
      'chef_cook:pick': Object.freeze([tone(700, 1050, 0.06, 0.07, 'triangle')]),
      'chef_cook:feast': Object.freeze([
        ...chime([523, 659, 784, 1046], { step: 0.08, len: 0.2, vol: 0.09, type: 'triangle' }),
        noise(500, 2800, 0.4, 0.14),
      ]),
      'chef_cook:heal': Object.freeze([tone(523, 784, 0.2, 0.09), tone(659, 988, 0.2, 0.07, 'sine', 0.1)]),
      'chef_cook:shield': Object.freeze([
        tone(1568, 1560, 0.3, 0.07, 'triangle'),
        tone(784, 780, 0.3, 0.06, 'triangle'),
      ]),
      'chef_cook:spray': Object.freeze([noise(700, 3000, 0.35, 0.16)]),
      'chef_cook:boom': Object.freeze([
        noise(1300, 90, 0.4, 0.26),
        tone(140, 38, 0.4, 0.22),
        tone(1180, 1120, 0.4, 0.08, 'triangle', 0.05),
      ]),
      'skill_hit:chef_flame': Object.freeze([noise(2400, 900, 0.08, 0.12)]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return t?.cooking ? '开锅中' : '食材 ' + (t?.ingredients ?? 0) + '/3';
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    const { pot = [], cookAt = null } = frame.ball.roleState ?? {};
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    drawHat(ctx, Math.sin(t * 2.6) * 0.07);
    // 已捡的食材挂在球底；开锅时抖动并冒热气。
    const shake = cookAt === null ? 0 : Math.sin(t * 50) * 1.6;
    pot.forEach((kind, i) => drawFood(ctx, kind, (i - 1) * 20 + shake, 38 - Math.abs(i - 1) * 6, 0.72));
    if (cookAt !== null) {
      ctx.save();
      for (let i = 0; i < 3; i++) {
        const rise = (t * 1.6 + i / 3) % 1;
        ctx.globalAlpha = 0.5 * (1 - rise);
        circle(ctx, (i - 1) * 16 + Math.sin(t * 6 + i) * 3, -48 - rise * 24, 4 + rise * 5, '#ffffff');
      }
      ctx.restore();
    }
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball, snapshot, time = 0 }) {
    for (const food of ball.roleState.foods ?? []) {
      const pop = Math.min(1, (snapshot.tick - food.born) / FOOD_POP_TICKS);
      ring(ctx, food.x, food.y, 17 * pop, '#ffffff38', 1.5);
      drawFood(ctx, food.kind, food.x, food.y + Math.sin(time * 3 + food.x) * 1.5, 0.95 * pop);
    }
  },
  drawEntity(ctx, { ball, time = 0, sprites }) {
    for (const flame of ball.roleState.flames ?? []) {
      const flicker = Math.sin(time * 40 + flame.x) * 1.5;
      sprites?.drawGlow?.(ctx, flame.x, flame.y, 20, '#ff7a2e', 0.6);
      line(ctx, flame.x - flame.vx * 0.045, flame.y - flame.vy * 0.045, flame.x, flame.y, '#ff6a2b', 9 + flicker);
      circle(ctx, flame.x, flame.y, 7 + flicker, '#ffb03a');
      circle(ctx, flame.x, flame.y, 3.4, '#fff3c4');
    }
  },
});

export default plugin;
