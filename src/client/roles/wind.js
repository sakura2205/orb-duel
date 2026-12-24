import { ROLE_PALETTE } from '../design/palette.js';
import { TAU, circle, poly, ring } from '../render/primitives.js';
import { drawOrbHp, drawOrbShell } from '../render/orb-base.js';
import { TICK_HZ } from '../../config/constants.js';

const ROLE_KEY = 'wind';
const CYAN = '#35f6e4';
const WIND_COST = 5;
const WAKE_READY_TICKS = 360;

export const plugin = Object.freeze({
  roleKey: ROLE_KEY,
  palette: ROLE_PALETTE[ROLE_KEY],
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([
      Object.freeze({
        from: 400,
        to: 900,
        len: 0.14,
        vol: 0.08,
        type: 'sine',
        stackScaleFrom: 70,
        stackScaleTo: 80,
      }),
      Object.freeze({ from: 1900, to: 850, len: 0.1, vol: 0.08, type: 'noise' }),
    ]),
  }),

  formatTelemetry(telemetry) {
    const remaining = Number.isFinite(telemetry?.wakeTicksRemaining)
      ? Math.max(0, telemetry.wakeTicksRemaining)
      : WAKE_READY_TICKS;
    return remaining <= 0 ? '风轨已布下' : `风轨 ${(remaining / TICK_HZ).toFixed(1)} 秒`;
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    const ball = frame?.ball ?? {};
    const time = Number.isFinite(frame?.time) ? frame.time : (frame?.snapshot?.elapsed ?? 0);

    drawOrbShell(ctx, frame);
    drawOrbHp(ctx, frame);

    const remaining = Number.isFinite(ball.telemetry?.wakeTicksRemaining)
      ? Math.max(0, ball.telemetry.wakeTicksRemaining)
      : WAKE_READY_TICKS;
    const charges = Math.max(
      0,
      Math.min(WIND_COST, Math.floor((WAKE_READY_TICKS - remaining) / 72)),
    );

    ctx.save();
    ctx.rotate(time * (1.8 + charges * 0.28));
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      ctx.rotate(TAU / 3);
      ctx.fillStyle = '#aefffa';
      ctx.beginPath();
      ctx.moveTo(33, 10);
      ctx.bezierCurveTo(53, -10, 22, -51, -15, -40);
      ctx.bezierCurveTo(30, -42, 37, -11, 33, 10);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    for (let j = 0; j < WIND_COST; j++) {
      const a = (TAU * j) / WIND_COST - Math.PI / 2;
      circle(ctx, Math.cos(a) * 31, Math.sin(a) * 31, 4.5, j < charges ? 'white' : '#067f81');
    }
    ctx.restore();
  },

  drawUnderlay(ctx, frame) {
    const ball = frame?.ball;
    const wake = ball?.roleState?.wake;
    if (!ball || ball.alive === false || !Array.isArray(wake) || wake.length < 2) return;

    const ready = (ball.telemetry?.wakeTicksRemaining ?? WAKE_READY_TICKS) <= 0;
    const alphaScale = ready ? 0.9 : 0.25;

    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 1; i < wake.length; i++) {
      const a = wake[i - 1];
      const b = wake[i];
      if (!a || !b) continue;
      const ax = a.x ?? 0;
      const ay = a.y ?? 0;
      const bx = b.x ?? 0;
      const by = b.y ?? 0;
      if (Math.hypot(ax - bx, ay - by) > 50) continue;
      ctx.globalAlpha = Math.max(0, (1 - i / 26) * alphaScale);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.strokeStyle = '#1dddc733';
      ctx.lineWidth = 30;
      ctx.stroke();
      ctx.strokeStyle = CYAN;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.restore();
  },

  drawEntity(ctx, frame) {
    const ball = frame?.ball;
    const gusts = frame?.snapshot?.entities?.gusts;
    if (!ball || !Array.isArray(gusts) || gusts.length === 0) return;

    ctx.save();
    ctx.lineCap = 'round';
    for (const g of gusts) {
      if (!g || g.ownerId !== ball.id) continue;
      if (g.kind != null && g.kind !== 'wind' && g.kind !== 'gust') continue;
      const r = Number.isFinite(g.radius) ? g.radius : (Number.isFinite(g.r) ? g.r : 0);
      if (r <= 0) continue;

      ctx.save();
      ctx.translate(g.x ?? 0, g.y ?? 0);
      if (g.maxRadius) ring(ctx, 0, 0, g.maxRadius, '#64ffed66', 2);
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = CYAN;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.stroke();

      for (let k = 0; k < 13; k++) {
        const a = (k * TAU) / 13 + r * 0.0017;
        ctx.strokeStyle = k % 2 ? '#caffff' : '#41f0df';
        ctx.lineWidth = (k % 3) + 2;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(0, r - 5 - (k % 4) * 6), a, a + 0.31);
        ctx.stroke();
        if (r > 38) {
          ctx.save();
          ctx.rotate(a);
          ctx.translate(r - 18, 0);
          ctx.beginPath();
          ctx.arc(-7, 0, 9, 0, Math.PI * 1.68);
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();
    }
    ctx.restore();
  },

  drawForeground(ctx, frame) {
    const ball = frame?.ball;
    const slams = frame?.vfx?.wallSlams;
    if (!ball || !Array.isArray(slams) || slams.length === 0) return;

    const firstWind = frame?.snapshot?.balls?.find((b) => b.roleKey === ROLE_KEY);
    const isPrimary = !firstWind || firstWind.id === ball.id;

    for (const s of slams) {
      if (!s) continue;
      const owner = s.ownerId ?? s.sourceId;
      if (owner != null ? owner !== ball.id : !isPrimary) continue;
      const duration = s.duration ?? 0.36;
      const f = (s.t ?? s.age ?? 0) / duration;
      if (f < 0 || f >= 1) continue;

      ctx.save();
      ctx.translate(s.x ?? 0, s.y ?? 0);
      ctx.globalAlpha = 1 - f;
      for (let j = 0; j < 13; j++) {
        ctx.rotate(TAU / 13);
        const x = 15 + f * 60;
        poly(ctx, j % 2 ? CYAN : 'white', x, -4, x + 32 * (1 - f), 0, x, 4);
      }
      ctx.restore();
    }
  },
});

export default plugin;
