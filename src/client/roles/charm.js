import { tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { TAU, circle, drawHeart } from '../render/primitives.js';
import { drawOrbHp, drawOrbShell } from '../render/orb-base.js';

const ROLE_KEY = 'charm';
const PINK = '#ff78be';
const LOVE_DELAY = 900;

export const plugin = Object.freeze({
  roleKey: ROLE_KEY,
  palette: ROLE_PALETTE[ROLE_KEY],
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([
      Object.freeze({ from: 590, to: 880, len: 0.15, vol: 0.07, type: 'sine' }),
    ]),
    skills: Object.freeze({
      charm_trap_trigger: Object.freeze([tone(880, 659, 0.2, 0.08), tone(659, 523, 0.25, 0.08, 'sine', 0.12)]),
    }),
  }),

  formatTelemetry(telemetry) {
    const paused = Boolean(telemetry?.paused);
    const remaining = Number.isFinite(telemetry?.castTicksRemaining)
      ? Math.max(0, telemetry.castTicksRemaining)
      : LOVE_DELAY;
    return `魅惑 ${paused ? '暂停' : `${(Math.ceil(remaining / 12) / 10).toFixed(1)} 秒`}`;
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    const ball = frame?.ball ?? {};
    const time = Number.isFinite(frame?.time) ? frame.time : (frame?.snapshot?.elapsed ?? 0);

    drawOrbShell(ctx, frame);
    drawOrbHp(ctx, frame);

    const remaining = Number.isFinite(ball.telemetry?.castTicksRemaining)
      ? Math.max(0, ball.telemetry.castTicksRemaining)
      : LOVE_DELAY;
    const ratio = Math.max(0, Math.min(1, 1 - remaining / LOVE_DELAY));

    ctx.save();
    if (ratio > 0) {
      ctx.strokeStyle = '#ffa1d2';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 34, -Math.PI / 2, -Math.PI / 2 + TAU * ratio);
      ctx.stroke();
    }
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      ctx.translate(23, -6);
      ctx.rotate(0.15 * Math.sin(time * 7));
      for (let j = 0; j < 3; j++) {
        ctx.fillStyle = ['#fff7fc', '#ffd1e9', '#ff9bd3'][j];
        ctx.beginPath();
        ctx.moveTo(0, 9);
        ctx.quadraticCurveTo(7, -3, 26 - j * 3, -13 + j * 6);
        ctx.quadraticCurveTo(24, 7 + j * 3, 0, 13);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    drawHeart(ctx, 0, -29, 10 + 2 * Math.cos(6 * time), PINK);
    ctx.restore();
  },

  drawUnderlay(ctx, frame) {
    const ball = frame?.ball;
    const heart = ball?.roleState?.heart;
    if (heart && ball.alive) {
      for (let i = 3; i > 0; i--) {
        circle(ctx, heart.x - i * heart.vx * 2, heart.y - i * heart.vy * 2, 10 - 2*i, '#ff78be77');
      }
      drawHeart(ctx, heart.x, heart.y, 16, PINK);
      drawHeart(ctx, heart.x, heart.y, 8, '#ffe1f4');
    }
    const heartTraps = frame?.snapshot?.entities?.heartTraps;
    if (!ball || ball.alive === false || !Array.isArray(heartTraps) || heartTraps.length === 0) return;

    const time = Number.isFinite(frame?.time) ? frame.time : (frame?.snapshot?.elapsed ?? 0);

    for (const h of heartTraps) {
      if (!h || h.ownerId !== ball.id) continue;
      const hx = h.x ?? 0;
      const hy = h.y ?? 0;
      circle(ctx, hx, hy, 30, '#ff78be36');
      drawHeart(ctx, hx, hy, 16 + 3 * Math.sin(time * 6), PINK);
    }
  },
});

export default plugin;
