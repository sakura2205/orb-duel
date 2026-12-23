import { ROLE_PALETTE } from '../design/palette.js';
import { circle } from '../render/primitives.js';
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

function drawWave(ctx, waveX, flow, height, time) {
  ctx.save();
  ctx.fillStyle = '#145ff42e';
  ctx.fillRect(waveX, 0, -flow * 96, height);
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.lineWidth = 6 - i;
    ctx.strokeStyle = CREST_COLORS[i];
    for (let y = 0; y <= height + 6; y += 6) {
      const x = waveX - flow * i * 18 + 8 * Math.sin(y / 25 + time * 6 - i);
      if (y === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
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
    return (t.flow === 1 ? '退潮' : '涨潮') + ' · ' + Math.ceil((t.tideTicksRemaining ?? 0) / 120) + ' 秒';
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    ctx.save();
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    const time = frame.time ?? frame.snapshot?.elapsed ?? 0;
    for (let i = 0; i < 3; i++) drawCurrent(ctx, time, i);
    drawOrbHp(ctx, frame);
    ctx.restore();
  },

  drawUnderlay(ctx, frame) {
    const { ball, snapshot } = frame;
    if (!ball) return;
    const t = frame.time ?? snapshot?.elapsed ?? 0;
    const height = snapshot?.height ?? 520;
    const gusts = snapshot?.entities?.gusts ?? [];

    let drewFromEntity = false;
    for (const g of gusts) {
      if (g.ownerId !== ball.id) continue;
      if (g.kind != null && g.kind !== 'tide') continue;
      const waveX = g.x ?? g.wave;
      if (waveX == null) continue;
      const flow = g.flow ?? g.direction ?? ball.telemetry?.flow ?? 1;
      drawWave(ctx, waveX, flow, height, t);
      drewFromEntity = true;
    }

    if (!drewFromEntity && ball.roleState?.wave != null) {
      const flow = ball.roleState.flow ?? ball.telemetry?.flow ?? 1;
      drawWave(ctx, ball.roleState.wave, flow, height, t);
    }
  },
});

export default plugin;
