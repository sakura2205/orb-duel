import { noise, tone } from '../audio/voices.js';
import { TICK_HZ } from '../../config/constants.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, line, poly } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const RAIL_GAP = 9;
const SLEEPER_REACH = 14;
const SMOKE_PUFFS = 3;
const CAR_COLORS = Object.freeze(['#3f7fc4', '#d99b2b', '#4c9e6a']);

/** 铁轨：枕木加两根钢轨；发车前闪烁提醒，车来了就稳住。 */
function drawTrack(ctx, points, isWaiting, time) {
  ctx.globalAlpha = isWaiting ? 0.4 + 0.2 * Math.sin(time * 14) : 0.34;
  const sides = points.slice(1).map((point, i) => {
    const angle = Math.atan2(point.y - points[i].y, point.x - points[i].x);
    return { ...point, nx: -Math.sin(angle), ny: Math.cos(angle) };
  });
  for (const { x, y, nx, ny } of sides) {
    line(ctx, x - nx * SLEEPER_REACH, y - ny * SLEEPER_REACH, x + nx * SLEEPER_REACH, y + ny * SLEEPER_REACH, '#8a6242', 4);
  }
  for (const side of [-RAIL_GAP, RAIL_GAP]) {
    ctx.beginPath();
    sides.forEach(({ x, y, nx, ny }, i) => ctx[i ? 'lineTo' : 'moveTo'](x + nx * side, y + ny * side));
    ctx.lineWidth = 2;
    ctx.strokeStyle = isWaiting ? '#ff9d7a' : '#c5ccd8';
    ctx.stroke();
  }
}

function drawCar(ctx, { x, y, angle }, index, time) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  if (index > 0) {
    poly(ctx, '#20242e', -21, -14, 21, -14, 21, 14, -21, 14);
    poly(ctx, CAR_COLORS[index % CAR_COLORS.length], -18, -11, 18, -11, 18, 11, -18, 11);
    for (const windowX of [-10, 0, 10]) poly(ctx, '#ffeeb0', windowX - 3, -5, windowX + 3, -5, windowX + 3, 5, windowX - 3, 5);
    ctx.restore();
    return;
  }
  poly(ctx, '#20242e', -22, -15, 14, -15, 26, 0, 14, 15, -22, 15);
  poly(ctx, '#d9483b', -19, -12, 12, -12, 21, 0, 12, 12, -19, 12);
  poly(ctx, '#7b241c', -19, -12, -6, -12, -6, 12, -19, 12);
  circle(ctx, 8, 0, 6, '#20242e');
  circle(ctx, 20, 0, 3.5, '#fff3b0');
  for (let i = 0; i < SMOKE_PUFFS; i++) {
    const drift = (time * 1.8 + i / SMOKE_PUFFS) % 1;
    ctx.globalAlpha = 0.4 * (1 - drift);
    circle(ctx, 8 - drift * 46, Math.sin(i * 2 + time * 5) * 5, 5 + drift * 8, '#e8ecf3');
  }
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'train',
  palette: ROLE_PALETTE.train,
  portrait: Object.freeze({ scale: 2.6, offsetX: 160, offsetY: 170 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(310, 260, 0.08, 0.08, 'square'), noise(1200, 700, 0.06, 0.05)]),
    skills: Object.freeze({
      'train_run:lay': Object.freeze([
        tone(1250, 1180, 0.06, 0.07, 'triangle'), tone(1250, 1180, 0.06, 0.07, 'triangle', 0.13),
        tone(1250, 1180, 0.06, 0.07, 'triangle', 0.26),
      ]),
      'train_run:depart': Object.freeze([
        tone(466, 452, 0.55, 0.07, 'square'), tone(587, 570, 0.55, 0.06, 'square'), noise(900, 2400, 0.4, 0.09),
      ]),
      'train_run:crash': Object.freeze([noise(1500, 180, 0.2, 0.22), tone(140, 48, 0.24, 0.18, 'sawtooth')]),
      'train_run:ride': Object.freeze([tone(660, 990, 0.1, 0.08, 'square'), tone(990, 1320, 0.12, 0.07, 'square', 0.1)]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '火车 ' + (t?.cars ?? 0) + ' 节 · 铺轨 ' + Math.ceil((t?.castTicksRemaining ?? 0) / TICK_HZ) + ' 秒';
  },
  drawBody(ctx, frame) {
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    // 司机帽：深色帽身、红帽圈、金色徽章。
    poly(ctx, '#27324a', -22, -21, -25, -39, 25, -39, 22, -21);
    line(ctx, -22, -23, 22, -23, '#d9483b', 5);
    poly(ctx, '#151c2c', -20, -20, 20, -20, 13, -14, -13, -14);
    circle(ctx, 0, -32, 5, '#ffd45e');
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball, snapshot, time = 0 }) {
    const { track = [], departAt = 0 } = ball.roleState;
    if (track.length < 2) return;
    ctx.save();
    drawTrack(ctx, track, snapshot.tick < departAt, time);
    ctx.restore();
  },
  drawEntity(ctx, { ball, time = 0 }) {
    // 从车尾画到车头，烟盖在车厢上面。
    const { train = [] } = ball.roleState;
    for (let i = train.length - 1; i >= 0; i--) drawCar(ctx, train[i], i, time);
  },
});

export default plugin;
