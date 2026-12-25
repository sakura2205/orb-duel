import { chime, noise, tone } from '../audio/voices.js';
import { TICK_HZ } from '../../config/constants.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, line, poly } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const LAYER_COLORS = Object.freeze(['#e0457b', '#e88a2e', '#3f9c6b', '#3f7fc4']);
const SHRINK_PER_LAYER = 0.09;
const FADE_TICKS = 60;

/** 五瓣小花，套娃的标志花纹。 */
function flower(ctx, x, y, size) {
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 - Math.PI / 2;
    circle(ctx, x + Math.cos(angle) * size, y + Math.sin(angle) * size, size * 0.62, '#ffe9b8');
  }
  circle(ctx, x, y, size * 0.55, '#e2a526');
}

/** 滚动的半边空壳：外面彩色，里面木色。 */
function drawShell(ctx, { radius, vx, vy }, color) {
  ctx.rotate(Math.atan2(vy, vx));
  ctx.beginPath();
  ctx.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, 0, 6, radius, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#e8c48c';
  ctx.fill();
  flower(ctx, 13, 0, 5);
}

function drawMini(ctx, { radius, lifeTicks }, color) {
  ctx.rotate(lifeTicks * 0.12);
  circle(ctx, 0, 3, radius, color);
  circle(ctx, 0, -7, radius * 0.7, color);
  circle(ctx, 0, -7, radius * 0.45, '#ffe2c4');
  circle(ctx, 0, 4, 3, '#ffe9b8');
}

export const plugin = Object.freeze({
  roleKey: 'doll',
  palette: ROLE_PALETTE.doll,
  portrait: Object.freeze({ scale: 2.7, offsetX: 160, offsetY: 166 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(390, 300, 0.05, 0.11, 'triangle')]),
    skills: Object.freeze({
      'doll_split:toss': Object.freeze(chime([780, 660, 880], { step: 0.05, len: 0.04, vol: 0.1, type: 'triangle' })),
      'doll_split:shed_shell': Object.freeze([
        noise(2400, 600, 0.09, 0.2), tone(240, 170, 0.1, 0.17, 'triangle'), tone(520, 1040, 0.16, 0.08, 'sine', 0.1),
      ]),
      'doll_split:crack': Object.freeze([noise(1900, 450, 0.1, 0.22), tone(210, 100, 0.09, 0.14, 'triangle')]),
      'doll_split:dodge': Object.freeze([noise(1200, 3600, 0.12, 0.1)]),
      'skill_hit:doll_mini': Object.freeze([tone(940, 610, 0.05, 0.12, 'triangle')]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '剩 ' + (t?.layers ?? 0) + ' 层 · 滚娃 ' + Math.ceil((t?.castTicksRemaining ?? 0) / TICK_HZ) + ' 秒';
  },
  drawBody(ctx, frame) {
    const layer = frame.ball.roleState?.layer ?? 0;
    const color = LAYER_COLORS[layer];
    ctx.save();
    ctx.scale(1 - layer * SHRINK_PER_LAYER, 1 - layer * SHRINK_PER_LAYER);
    // 头巾裹着的小脑袋露在上面，下面是绣花的身子。
    circle(ctx, 0, -31, 14, color);
    circle(ctx, 0, -31, 9.5, '#ffe2c4');
    for (const x of [-3.5, 3.5]) circle(ctx, x, -31, 1.4, '#3a2413');
    circle(ctx, 0, -27, 1.8, '#d8455c');
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    poly(ctx, color, -9, -20, 9, -20, 4, -13, -4, -13);
    line(ctx, -25, 12, 25, 12, color, 3);
    flower(ctx, 0, 21, 4.5);
    drawOrbHp(ctx, frame);
    ctx.restore();
  },
  drawEntity(ctx, { ball }) {
    const { rollers = [] } = ball.roleState;
    rollers.forEach((roller, i) => {
      const color = LAYER_COLORS[i % LAYER_COLORS.length];
      ctx.save();
      ctx.globalAlpha = Math.min(1, roller.lifeTicks / FADE_TICKS);
      ctx.translate(roller.x, roller.y);
      if (roller.isShell) drawShell(ctx, roller, color);
      else drawMini(ctx, roller, color);
      ctx.restore();
    });
  },
});

export default plugin;
