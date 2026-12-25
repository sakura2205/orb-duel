import { tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { TAU, circle, poly } from '../render/primitives.js';
import { drawOrbHp, drawOrbShell } from '../render/orb-base.js';

const ROLE_KEY = 'magnet';
const STEEL = '#b3b9c2';
const MAG_TIME = 780;

function drawBlades(ctx, size, spin) {
  ctx.save();
  ctx.rotate(spin);
  ctx.scale(size, size);
  for (let k = 0; k < 3; k++) {
    ctx.rotate(TAU / 3);
    ctx.fillStyle = '#697688';
    ctx.beginPath();
    ctx.moveTo(-15, -29);
    ctx.quadraticCurveTo(17, -58, 39, -8);
    ctx.lineTo(14, -22);
    ctx.lineTo(-6, -22);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e5edf7';
    ctx.beginPath();
    ctx.moveTo(-14, -30);
    ctx.quadraticCurveTo(17, -57, 39, -8);
    ctx.quadraticCurveTo(20, -31, 4, -29);
    ctx.closePath();
    ctx.fill();
    poly(ctx, '#93a4b8', -12, -29, 6, -36, 16, -31, 4, -29);
    poly(ctx, '#ffffff', 8, -36, 22, -30, 38, -10, 24, -23);
    circle(ctx, 0, -27, 2, '#333f50');
  }
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: ROLE_KEY,
  palette: ROLE_PALETTE[ROLE_KEY],
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([
      Object.freeze({ from: 690, to: 710, len: 0.24, vol: 0.08, type: 'sine' }),
      Object.freeze({ from: 1580, to: 1620, len: 0.12, vol: 0.04, type: 'sine' }),
    ]),
    skills: Object.freeze({
      magnet_lock: Object.freeze([
        tone(1240, 1240, 0.05, 0.05, 'square'),
        tone(1580, 1580, 0.07, 0.05, 'square', 0.07),
      ]),
    }),
  }),

  formatTelemetry(telemetry) {
    const discReturning = telemetry?.discReturning ?? null;
    if (discReturning !== null) return discReturning ? '磁力回收' : '飞刃追击';
    const bladeReady = Boolean(telemetry?.bladeReady);
    const remaining = Number.isFinite(telemetry?.bladeTicksRemaining)
      ? Math.max(0, telemetry.bladeTicksRemaining)
      : MAG_TIME;
    return `磁刃 ${bladeReady ? '就绪' : `${(Math.ceil(remaining / 12) / 10).toFixed(1)} 秒`}`;
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    const ball = frame?.ball ?? {};
    const time = Number.isFinite(frame?.time) ? frame.time : (frame?.snapshot?.elapsed ?? 0);

    drawOrbShell(ctx, frame);
    drawOrbHp(ctx, frame);

    const remaining = Number.isFinite(ball.telemetry?.bladeTicksRemaining)
      ? Math.max(0, ball.telemetry.bladeTicksRemaining)
      : MAG_TIME;
    const ratio = Math.max(0, Math.min(1, 1 - remaining / MAG_TIME));
    const hasDisc = (ball.telemetry?.discReturning ?? null) !== null;

    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#e2ebf5';
    ctx.beginPath();
    ctx.arc(0, 0, 27, 0, TAU);
    ctx.stroke();

    if (ratio > 0) {
      ctx.strokeStyle = '#82deff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 31, -Math.PI / 2, -Math.PI / 2 + TAU * ratio);
      ctx.stroke();
    }

    if (!hasDisc) {
      drawBlades(ctx, 1.21, time * 3 + 5 * ratio ** 3);
    }
    ctx.restore();
  },

  drawEntity(ctx, frame) {
    const ball = frame?.ball;
    const missiles = frame?.snapshot?.entities?.missiles;
    if (!ball || ball.alive === false || !Array.isArray(missiles) || missiles.length === 0) return;

    const time = Number.isFinite(frame?.time) ? frame.time : (frame?.snapshot?.elapsed ?? 0);
    const sprites = frame?.sprites;

    for (const s of missiles) {
      if (!s || s.ownerId !== ball.id) continue;
      if (s.kind != null && s.kind !== 'disc' && s.kind !== 'magnet') continue;

      const sx = s.x ?? 0;
      const sy = s.y ?? 0;
      const returning = Boolean(s.returning ?? s.back);

      ctx.save();
      if (returning) {
        ctx.strokeStyle = '#9ee4ff9c';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 8]);
        ctx.lineDashOffset = -time * 112;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ball.x ?? sx, ball.y ?? sy);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (Array.isArray(s.tail)) {
        for (let i = 0; i < s.tail.length; i++) {
          const pt = s.tail[i];
          const tx = Array.isArray(pt) ? pt[0] : pt?.x;
          const ty = Array.isArray(pt) ? pt[1] : pt?.y;
          if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
          ctx.globalAlpha = Math.max(0, 0.24 * (1 - i / 10));
          circle(ctx, tx, ty, Math.max(1, 15 - i), returning ? '#62c6ff' : STEEL);
        }
      }

      ctx.globalAlpha = 1;
      ctx.translate(sx, sy);
      if (sprites?.drawGlow) sprites.drawGlow(ctx, 0, 0, 26, returning ? '#53bcff' : '#ffffff', 0.38);
      drawBlades(ctx, 0.58, time * 23);
      circle(ctx, 0, 0, 13, '#647489');
      circle(ctx, 0, 0, 10, '#202939');
      circle(ctx, 0, 0, 6, returning ? '#65dcff' : '#ffb454');
      circle(ctx, 0, 0, 3, 'white');
      ctx.restore();
    }
  },
});

export default plugin;
