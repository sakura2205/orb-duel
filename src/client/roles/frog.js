import { noise, tone } from '../audio/voices.js';
import { TICK_HZ } from '../../config/constants.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, line, ring } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const LEAP_HEIGHT = 46;
const SPLASH_REACH = 165;
const SPLASH_TICKS = 34;
const DROPS = 12;
const PAD_RADIUS = 26;
const PAD_TICKS = 1500;
const PAD_FADE_TICKS = 120;

/** 离地高度：起跳和落地为 0，半空最高。 */
function heightOf(ball) {
  const { leaptAt = 0, landAt = null } = ball.roleState ?? {};
  const left = ball.telemetry?.airTicks ?? 0;
  return landAt === null ? 0 : Math.sin(Math.PI * Math.min(1, left / (landAt - leaptAt))) * LEAP_HEIGHT;
}

/** 缺了一角的圆荷叶，带几根叶脉。 */
function drawPad(ctx, { x, y, born }, tick) {
  ctx.save();
  ctx.globalAlpha = 0.75 * Math.min(1, (PAD_TICKS - (tick - born)) / PAD_FADE_TICKS);
  ctx.translate(x, y);
  ctx.rotate(born * 0.7);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, PAD_RADIUS, 0.3, Math.PI * 2 - 0.3);
  ctx.closePath();
  ctx.fillStyle = '#2f8a4a';
  ctx.fill();
  for (const angle of [1, 2, 3.14, 4.28, 5.28]) line(ctx, 0, 0, Math.cos(angle) * 21, Math.sin(angle) * 21, '#7bd08a', 1.5);
  ctx.restore();
}

function drawSplash(ctx, { x, y, born }, tick) {
  const u = (tick - born) / SPLASH_TICKS;
  ctx.save();
  ctx.globalAlpha = 0.6 * (1 - u);
  ring(ctx, x, y, SPLASH_REACH * Math.sqrt(u), '#8fe3ff', 5 * (1 - u) + 1);
  ring(ctx, x, y, SPLASH_REACH * 0.62 * Math.sqrt(u), '#d8f6ff', 2.5);
  for (let i = 0; i < DROPS; i++) {
    const angle = (i / DROPS) * Math.PI * 2 + born;
    const reach = 24 + u * SPLASH_REACH * 0.7;
    circle(ctx, x + Math.cos(angle) * reach, y + Math.sin(angle) * reach - Math.sin(Math.PI * u) * 22, 4 * (1 - u) + 1, '#bff0ff');
  }
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'frog',
  palette: ROLE_PALETTE.frog,
  portrait: Object.freeze({ scale: 2.7, offsetX: 160, offsetY: 168 }),
  needsTargetAngle: false,
  topPassWhen: (ball) => ball.telemetry?.airTicks > 0,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(180, 260, 0.08, 0.1)]),
    skills: Object.freeze({
      'frog_leap:leap': Object.freeze([tone(190, 640, 0.2, 0.13), tone(120, 105, 0.07, 0.12, 'sawtooth')]),
      'frog_leap:chain': Object.freeze([tone(320, 980, 0.16, 0.12), tone(140, 120, 0.06, 0.12, 'sawtooth')]),
      'frog_leap:splash': Object.freeze([noise(700, 2600, 0.24, 0.18), tone(260, 90, 0.16, 0.13)]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    if (t?.airTicks > 0) return t.chain > 0 ? '空中 · 连跳 ' + t.chain : '空中';
    return '起跳 ' + Math.ceil((t?.castTicksRemaining ?? 0) / TICK_HZ) + ' 秒';
  },
  drawBody(ctx, frame) {
    const height = heightOf(frame.ball);
    ctx.save();
    if (height > 0) {
      ctx.save();
      ctx.scale(1, 0.45);
      circle(ctx, 0, 40, 26 - height * 0.18, '#00000066');
      ctx.restore();
      ctx.translate(0, -height);
      ctx.scale(1 + height * 0.004, 1 + height * 0.004);
    }
    // 腾空时后腿伸直，落地时蹲着。
    const stretch = height > 0 ? 14 : 0;
    for (const side of [1, -1]) {
      ctx.lineCap = 'round';
      line(ctx, side * 18, 16, side * (31 - stretch * 0.4), 20 + stretch, '#4f9a27', 8);
      line(ctx, side * (31 - stretch * 0.4), 20 + stretch, side * 36, 29 + stretch, '#4f9a27', 5);
    }
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    for (const side of [1, -1]) {
      circle(ctx, side * 14, -26, 10, '#7ac943');
      circle(ctx, side * 14, -27, 6.5, '#fdfbe0');
      line(ctx, side * 14 - 4, -27, side * 14 + 4, -27, '#1f2b14', 3);
    }
    line(ctx, -11, 17, 11, 17, '#2f5c14', 2.5);
    drawOrbHp(ctx, frame);
    ctx.restore();
  },
  drawUnderlay(ctx, { ball, snapshot }) {
    const { pads = [], splash = null } = ball.roleState;
    for (const pad of pads) drawPad(ctx, pad, snapshot.tick);
    if (splash && snapshot.tick - splash.born < SPLASH_TICKS) drawSplash(ctx, splash, snapshot.tick);
  },
});

export default plugin;
