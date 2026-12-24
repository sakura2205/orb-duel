import { ROLE_PALETTE } from '../design/palette.js';
import { circle, poly } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const BASE_HZ = 200;
const CREST_COLORS = Object.freeze(['#b8efff', '#509aff', '#174de4']);

// 三股水带共用连续相位。波峰、高光和甩出的水珠以不同速度沿弧线前进。
const SECTOR = Math.PI * 2 / 3;

function drawCurrent(ctx, time, index) {
  const phase = time * 4.2 + index * SECTOR;
  const crest = 37 + 2.5 * Math.sin(phase);
  ctx.save();
  ctx.rotate(index * SECTOR + time * 0.86);
  ctx.beginPath();
  ctx.moveTo(-28, -5);
  ctx.bezierCurveTo(-26, -25, -10, -crest, 7, -crest);
  ctx.quadraticCurveTo(19, -crest, 24, -24);
  ctx.bezierCurveTo(11, -33, -15, -26, -28, -5);
  ctx.fillStyle = '#32bfff';
  ctx.fill();

  // 内侧较深的回流与外缘白浪之间留出蓝色水面。
  ctx.beginPath();
  ctx.moveTo(-25, -10);
  ctx.quadraticCurveTo(-6, -34, 19, -28);
  ctx.quadraticCurveTo(-5, -25, -25, -10);
  ctx.fillStyle = '#1977ed';
  ctx.fill();

  ctx.lineCap = 'round';
  for (let k = 0; k < 2; k++) {
    const u = (time * 0.84 + index / 3 + k * 0.5) % 1;
    const strength = Math.sin(u * Math.PI);
    const angle = -2.72 + 1.69 * u;
    const radius = 28 + (crest - 28) * Math.sin(u * 2.15);
    ctx.beginPath();
    ctx.arc(0, 0, radius, angle - 0.38 * strength, angle);
    ctx.lineWidth = 0.5 + 2.4 * strength;
    ctx.strokeStyle = '#d8fbff';
    ctx.stroke();

    const spray = radius + 3 + 6 * u;
    circle(ctx, spray * Math.cos(angle), spray * Math.sin(angle), 2.6 * strength, '#b6f4ff');
  }
  ctx.restore();
}

// 局部坐标 +x 为推进方向，浪头与判定共用中心和宽度。
function drawWave(ctx, wave, time) {
  const half = wave.width / 2;
  ctx.save();
  ctx.translate(wave.x, wave.y);
  ctx.rotate(Math.atan2(wave.dy, wave.dx));
  ctx.lineCap = 'round';
  for (let i = 2; i >= 0; i--) {
    const edge = [];
    const back = [];
    for (let k = 0; k <= 40; k++) {
      const y = half * (k / 20 - 1);
      const taper = Math.sqrt(Math.max(0, 1 - (y / half) ** 2));
      const phase = y / 13 + time * 7 - i;
      const x = (Math.sin(phase) * 5 - i * 12) * taper;
      edge.push(x, y);
      back.unshift(x - (46 + 13 * Math.cos(phase * 0.7)) * taper, y);
    }
    poly(ctx, ['#31caff44', '#167dff5c', '#234fff55'][i], ...edge, ...back);
    ctx.beginPath();
    ctx.moveTo(edge[0], edge[1]);
    for (let j = 2; j < edge.length; j += 2) ctx.lineTo(edge[j], edge[j + 1]);
    ctx.strokeStyle = CREST_COLORS[i];
    ctx.lineWidth = 6 - i;
    ctx.stroke();
  }
  for (let k = 0; k < 22; k++) {
    const p = (time * 2 + k * 0.618) % 1;
    const y = half * Math.sin(k * 4.8);
    circle(ctx, 4 + p * 16, y, (1 - p) * 3.4, '#c9fcff');
  }
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'tide',
  palette: ROLE_PALETTE.tide,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([
      Object.freeze({ from: BASE_HZ * 1.4, to: BASE_HZ, len: 0.11, vol: 0.075, type: 'sine' }),
    ]),
    cast: Object.freeze({ baseHz: BASE_HZ, mult: 0.42, waveform: 'noise' }),
  }),

  formatTelemetry(telemetry) {
    const t = telemetry ?? {};
    return t.surfTicks > 0 ? '踏浪加速 · ' + (t.surfTicks / 120).toFixed(1) + ' 秒'
      : '撞墙起浪 · ' + (t.waveCount ?? 0) + ' 道';
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    ctx.save();
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    const time = frame.time ?? frame.snapshot?.elapsed ?? 0;
    for (let i = 0; i < 3; i++) drawCurrent(ctx, time, i);
    if (frame.ball?.status?.surfTicks > 0) {
      ctx.save();
      ctx.rotate(Math.atan2(frame.ball.vy, frame.ball.vx));
      for (const side of [-1, 1]) {
        poly(ctx, '#6deaffbb', -14, side * 27, -74, side * 37, -27, side * 19);
        circle(ctx, -42 - 28 * ((time * 3) % 1), side * 24, 3, '#d8fbff');
      }
      ctx.restore();
    }
    drawOrbHp(ctx, frame);
    ctx.restore();
  },

  drawUnderlay(ctx, frame) {
    const { ball, snapshot } = frame;
    if (!ball) return;
    const t = frame.time ?? snapshot?.elapsed ?? 0;
    for (const wave of ball.roleState?.waves ?? []) drawWave(ctx, wave, t);
  },
});

export default plugin;
