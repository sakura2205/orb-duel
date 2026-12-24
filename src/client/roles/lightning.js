import { ROLE_PALETTE } from '../design/palette.js';
import { TAU, poly, circle, ring } from '../render/primitives.js';
import { drawOrbHp, drawOrbShell } from '../render/orb-base.js';
import { TICK_HZ } from '../../config/constants.js';

const ROLE_KEY = 'lightning';
const YELLOW = '#ffe435';
const CAPACITY = 6;
const STORM_TIME = 900;

export const plugin = Object.freeze({
  roleKey: ROLE_KEY,
  palette: ROLE_PALETTE[ROLE_KEY],
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([
      Object.freeze({
        from: 360,
        to: 612,
        len: 0.14,
        vol: 0.09,
        type: 'sine',
        stackScaleFrom: 106,
        stackScaleTo: 180.2,
      }),
      Object.freeze({ from: 2200, to: 460, len: 0.055, vol: 0.08, type: 'noise' }),
    ]),
  }),

  formatTelemetry(telemetry) {
    const remaining = Number.isFinite(telemetry?.strikeTicksRemaining)
      ? Math.max(0, telemetry.strikeTicksRemaining)
      : STORM_TIME;
    return `雷击 ${(remaining / TICK_HZ).toFixed(1)} 秒`;
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    const ball = frame?.ball ?? {};
    const time = Number.isFinite(frame?.time) ? frame.time : (frame?.snapshot?.elapsed ?? 0);
    const sprites = frame?.sprites;

    drawOrbShell(ctx, frame);
    drawOrbHp(ctx, frame);

    const remaining = Number.isFinite(ball.telemetry?.strikeTicksRemaining)
      ? Math.max(0, ball.telemetry.strikeTicksRemaining)
      : STORM_TIME;
    const charged = Math.max(0, Math.min(CAPACITY, Math.floor(((STORM_TIME - remaining) * CAPACITY) / STORM_TIME)));

    ctx.save();
    if (charged >= CAPACITY - 1 && sprites?.drawGlow) {
      sprites.drawGlow(ctx, 0, 0, 44, YELLOW, 0.35);
    }
    for (let i = 0; i < CAPACITY; i++) {
      const start = -Math.PI / 2 + (TAU * i) / CAPACITY;
      ctx.beginPath();
      ctx.arc(0, 0, 35, start + 0.07, start + TAU / CAPACITY - 0.07);
      ctx.strokeStyle = i < charged ? '#fff366' : '#76622b';
      ctx.lineWidth = i < charged ? 5 : 3;
      ctx.stroke();
    }
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      ctx.translate(34, 0);
      ctx.rotate(0.26 * Math.sin(time * 7));
      poly(ctx, '#ffa41b', -5, -19, 12, -19, 4, -4, 14, -4, -7, 20, -2, 4, -12, 4);
      poly(ctx, '#fffaa2', -3, -17, 9, -17, 1, -2, 10, -2, -4, 14, 1, 2, -9, 2);
      ctx.restore();
    }
    ctx.restore();
  },

  drawUnderlay(ctx, { ball }) {
    const w = ball?.roleState?.warning;
    if (!w) return;
    const f = w.left / 54;
    circle(ctx, w.x, w.y, w.r, '#ffcf2726');
    ring(ctx, w.x, w.y, w.r, '#ffe435', 2);
    ring(ctx, w.x, w.y, w.r * f, '#fff6ae', 3);
    ctx.save();
    ctx.translate(w.x, w.y);
    poly(ctx, '#fff2a2', 5,-22, -13,3, -2,3, -6,21, 14,-4, 3,-4);
    ctx.restore();
  },

  drawForeground(ctx, frame) {
    const ball = frame?.ball;
    const arcs = frame?.vfx?.arcs;
    if (!ball || !Array.isArray(arcs) || arcs.length === 0) return;

    const firstLightning = frame?.snapshot?.balls?.find((b) => b.roleKey === ROLE_KEY);
    const isPrimary = !firstLightning || firstLightning.id === ball.id;

    for (const a of arcs) {
      if (!a) continue;
      const owner = a.ownerId ?? a.ballId;
      if (owner != null ? owner !== ball.id : !isPrimary) continue;

      const t = a.t ?? a.age ?? 0;
      const hop = a.hop ?? 0;
      const age = t - hop * 0.07;
      if (age < 0 || age > 0.36) continue;

      const x1 = a.x1 ?? a.x ?? 0;
      const y1 = a.y1 ?? a.y ?? 0;
      const x2 = a.x2 ?? a.X ?? x1;
      const y2 = a.y2 ?? a.Y ?? y1;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const length = Math.hypot(dx, dy);
      const count = Math.max(4, Math.ceil(length / 23));
      const phase = (a.seed ?? 0) + Math.floor(age * 26);

      ctx.save();
      ctx.translate(x1, y1);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.globalAlpha = Math.pow(1 - age / 0.36, 0.7);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (let j = 1; j < count; j++) {
        const x = (j * length) / count;
        const y =
          (Math.sin(j * 14.41 + phase * 4) + Math.sin(j * 38.84 - phase * 2)) *
          Math.min(13, length * 0.075);
        ctx.lineTo(x, y);
        if (j % 4 === 1) {
          const s = j % 8 === 1 ? 1 : -1;
          ctx.lineTo(x + 9, y + s * 16);
          ctx.lineTo(x + 23, y + s * 19);
          ctx.lineTo(x + 35, y + s * 40);
          ctx.moveTo(x, y);
        }
      }
      ctx.lineTo(length, 0);

      for (const [width, color] of [
        [14, '#f5a50066'],
        [7, '#ffdc21'],
        [3, '#ffffee'],
      ]) {
        ctx.lineWidth = width * (hop ? 0.65 : 1);
        ctx.strokeStyle = color;
        ctx.stroke();
      }

      ctx.translate(length, 0);
      ctx.strokeStyle = '#fffab1';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 27 + age * 120, 0, TAU);
      ctx.stroke();
      for (let i = 0; i < 10; i++) {
        ctx.rotate(Math.PI / 5);
        const x = 29 + age * 110;
        poly(ctx, i % 2 ? YELLOW : 'white', x, -3, x + 26 - age * 50, 0, x, 3);
      }
      ctx.restore();
    }
  },
});

export default plugin;
