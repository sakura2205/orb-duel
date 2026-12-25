import { chime, noise, tone } from '../audio/voices.js';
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
    bounce: Object.freeze([tone(980, 720, 0.05, 0.07, 'triangle')]),
    skills: Object.freeze({
      'cue_shot:rack': Object.freeze([
        ...chime([1500, 1700, 1450, 1620], { step: 0.05, len: 0.03, vol: 0.08, type: 'triangle' }),
      ]),
      'cue_shot:break': Object.freeze([
        tone(2100, 1500, 0.04, 0.15, 'triangle'),
        noise(4200, 2000, 0.05, 0.15),
        ...chime([1700, 1450, 1880], { step: 0.05, len: 0.03, vol: 0.08, type: 'triangle', delay: 0.05 }),
      ]),
      'cue_shot:pot': Object.freeze([
        tone(1650, 1300, 0.04, 0.12, 'triangle'),
        tone(240, 150, 0.1, 0.1, 'sine', 0.04),
      ]),
      'cue_shot:black': Object.freeze([
        tone(1200, 900, 0.05, 0.15, 'triangle'),
        tone(150, 55, 0.35, 0.22),
        noise(1400, 300, 0.12, 0.12),
      ]),
    }),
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
