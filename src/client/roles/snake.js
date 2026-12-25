import { noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, line, poly } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const SEGMENT_RADIUS = 13;
const SKIN = '#2fa84f';
const SKIN_DARK = '#1c6b34';
const SKIN_LIGHT = '#a5ec7e';
const BEAN_COLORS = Object.freeze(['#ff6b6b', '#ffd23f', '#5ad1ff', '#c58bff', '#ffa14a']);

/** 一节蛇身：深色描边、亮背纹，越靠近尾巴越细。 */
function drawSegment(ctx, x, y, r) {
  circle(ctx, x, y, r, SKIN_DARK);
  circle(ctx, x, y, r - 2, SKIN);
  circle(ctx, x - r * 0.2, y - r * 0.25, r * 0.42, SKIN_LIGHT);
}

function drawTongue(ctx, angle, reach) {
  ctx.save();
  ctx.rotate(angle);
  line(ctx, 24, 0, 30 + reach, 0, '#ff4d6d', 3);
  line(ctx, 30 + reach, 0, 36 + reach, -5, '#ff4d6d', 2);
  line(ctx, 30 + reach, 0, 36 + reach, 5, '#ff4d6d', 2);
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'snake',
  palette: ROLE_PALETTE.snake,
  portrait: Object.freeze({ scale: 2.6, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(260, 420, 0.09, 0.05, 'square')]),
    skills: Object.freeze({
      'snake_body:eat': Object.freeze([tone(520, 1040, 0.07, 0.05, 'square')]),
      'snake_body:cut': Object.freeze([tone(620, 120, 0.25, 0.08, 'square'), noise(2600, 700, 0.12, 0.13)]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '身长 ' + (t?.length ?? 0) + ' 节 · 豆子 ' + (t?.beans ?? 0);
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    const flick = Math.max(0, Math.sin(t * 5)) * 6;
    drawTongue(ctx, frame.ball.facingAngle ?? 0, flick);
    // 头冠：三片背鳍，随呼吸轻轻开合。
    for (const side of [-1, 0, 1]) {
      const lean = side * (9 + Math.sin(t * 2.4));
      poly(ctx, side ? SKIN : SKIN_LIGHT, lean - 6, -24, lean * 1.7, -40 + Math.abs(side) * 5, lean + 6, -24);
    }
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball, time = 0 }) {
    const { beans = [], body = [] } = ball.roleState;
    ctx.save();
    for (const [i, bean] of beans.entries()) {
      const pulse = Math.sin(time * 4 + i * 1.7);
      ctx.globalAlpha = 0.8;
      circle(ctx, bean.x, bean.y, 6 + pulse, BEAN_COLORS[bean.color]);
      circle(ctx, bean.x - 2, bean.y - 2, 1.8, '#ffffffc0');
    }
    ctx.restore();
    for (let i = body.length - 1; i >= 0; i--) {
      drawSegment(ctx, body[i].x, body[i].y, SEGMENT_RADIUS * (i === body.length - 1 ? 0.72 : 1));
    }
  },
});

export default plugin;
