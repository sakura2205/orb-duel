import { TICK_HZ } from '../../config/constants.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, line, label } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const LIFE_TICKS = 1500;
const FADE_TICKS = 90;
const BALL_RADIUS = 13;
const TAIL_SPEED = 130;
/** 台球标准配色，下标即号码。 */
const COLORS = Object.freeze(['', '#f7c948', '#2f6fed', '#e5383b', '#7b3fb5', '#ff8c32', '#2a9d5c', '#8f2d3a', '#15171c']);

function drawPoolBall(ctx, x, y, r, number) {
  circle(ctx, x, y, r, number === 8 ? '#e8edf5' : '#00000066');
  circle(ctx, x, y, r - 1.2, COLORS[number]);
  circle(ctx, x, y, r * 0.52, '#ffffff');
  label(ctx, number, x, y + 0.5, '#15171c', Math.round(r * 0.85));
  circle(ctx, x - r * 0.45, y - r * 0.5, r * 0.18, '#ffffffb0');
}

const CROWN = Object.freeze([[-7, -31, 1], [7, -31, 3], [0, -43, 8]]);

/** 斜插在背后的球杆，随时间前后试杆。 */
function drawCueStick(ctx, slide) {
  ctx.save();
  ctx.rotate(-0.72);
  line(ctx, -52 + slide, 0, 50 + slide, 0, '#5b3418', 6);
  line(ctx, -10 + slide, 0, 50 + slide, 0, '#e2b878', 4);
  line(ctx, 46 + slide, 0, 52 + slide, 0, '#4cc9f0', 4);
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'cue',
  palette: ROLE_PALETTE.cue,
  portrait: Object.freeze({ scale: 2.5, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([Object.freeze({ from: 980, to: 720, len: 0.05, vol: 0.07, type: 'triangle' })]),
    cast: Object.freeze({ baseHz: 860, mult: 0.6, waveform: 'triangle' }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '彩球 ' + (t?.shots ?? 0) + ' · 摆球 ' + Math.ceil((t?.castTicksRemaining ?? 0) / TICK_HZ) + ' 秒';
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    drawCueStick(ctx, Math.sin(t * 3) * 4);
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    // 头顶叠着三颗小球，固定不动，不会与场上滚动的彩球混淆。
    for (const [x, y, number] of CROWN) drawPoolBall(ctx, x, y, 7, number);
    drawOrbHp(ctx, frame);
  },
  drawEntity(ctx, { ball, snapshot }) {
    ctx.save();
    ctx.lineCap = 'round';
    for (const shot of ball.roleState.shots ?? []) {
      const left = shot.born + LIFE_TICKS - snapshot.tick;
      const visible = Math.min(1, left / FADE_TICKS);
      if (Math.hypot(shot.vx, shot.vy) >= TAIL_SPEED) {
        ctx.globalAlpha = 0.3 * visible;
        line(ctx, shot.x - shot.vx * 0.07, shot.y - shot.vy * 0.07, shot.x, shot.y, '#ffffff', BALL_RADIUS);
      }
      ctx.globalAlpha = visible;
      drawPoolBall(ctx, shot.x, shot.y, BALL_RADIUS, shot.number);
    }
    ctx.restore();
  },
});

export default plugin;
