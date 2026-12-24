import { ROLE_PALETTE } from '../design/palette.js';
import { TAU, drawCrystal, poly } from '../render/primitives.js';
import { drawOrbHp, drawOrbShell } from '../render/orb-base.js';

const ROLE_KEY = 'frost';
const BLUE = '#56caff';
const ICE_DELAY = 515;

export const plugin = Object.freeze({
  roleKey: ROLE_KEY,
  palette: ROLE_PALETTE[ROLE_KEY],
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([
      Object.freeze({ from: 880, to: 1300, len: 0.2, vol: 0.065, type: 'sine' }),
      Object.freeze({ from: 1760, to: 1900, len: 0.13, vol: 0.035, type: 'sine' }),
    ]),
  }),

  formatTelemetry(telemetry) {
    const chargingSlow = Boolean(telemetry?.chargingSlow);
    const remaining = Number.isFinite(telemetry?.lanceTicksRemaining)
      ? Math.max(0, telemetry.lanceTicksRemaining)
      : ICE_DELAY;
    return `冰晶 ${chargingSlow ? '慢充' : `${(Math.ceil(remaining / 12) / 10).toFixed(1)} 秒`}`;
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    const ball = frame?.ball ?? {};
    const time = Number.isFinite(frame?.time) ? frame.time : (frame?.snapshot?.elapsed ?? 0);

    drawOrbShell(ctx, frame);
    drawOrbHp(ctx, frame);

    ctx.save();
    ctx.rotate(time * 0.8);
    for (let k = 0; k < 6; k++) {
      ctx.rotate(Math.PI / 3);
      drawCrystal(ctx, 0, -30, k % 2 ? 6 : 10, k % 2 ? '#349aff' : BLUE);
    }
    ctx.restore();

    const remaining = Number.isFinite(ball.telemetry?.lanceTicksRemaining)
      ? ball.telemetry.lanceTicksRemaining
      : ICE_DELAY;
    const chargeRatio = Math.max(0, Math.min(1, 1 - remaining / ICE_DELAY));
    if (chargeRatio > 0) {
      ctx.save();
      ctx.strokeStyle = '#a9f7ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 39, -Math.PI / 2, -Math.PI / 2 + TAU * chargeRatio);
      ctx.stroke();
      ctx.restore();
    }
  },

  drawEntity(ctx, frame) {
    const ball = frame?.ball;
    const shards = frame?.snapshot?.entities?.shards;
    if (!ball || !Array.isArray(shards) || shards.length === 0) return;


    const sprites = frame?.sprites;

    for (const s of shards) {
      if (!s || s.ownerId !== ball.id) continue;
      if (s.kind != null && s.kind !== 'frost' && s.kind !== 'lance') continue;
      const sx = s.x ?? 0;
      const sy = s.y ?? 0;
      const dir = Math.atan2(s.vy ?? 0, s.vx ?? 0);

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(dir);
      poly(ctx, '#4fbeff80', -54, 0, 0, -6, 4, 0, 0, 6);
      if (sprites?.drawGlow) sprites.drawGlow(ctx, 2, 0, 22, BLUE, 0.42);
      poly(ctx, '#359bff', -14, 0, -3, -8, 20, 0, -3, 8);
      poly(ctx, '#e4ffff', -14, 0, -3, -8, 20, 0);
      ctx.restore();
    }
  },
});

export default plugin;
