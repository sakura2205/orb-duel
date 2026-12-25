import { chime, noise } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { TAU, circle, drawLeaf, label, poly } from '../render/primitives.js';
import { drawOrbHp, drawOrbShell } from '../render/orb-base.js';
import { BALL_RADIUS, TICK_HZ } from '../../config/constants.js';

const ROLE_KEY = 'garden';
const GREEN = '#63ed91';
const BASE_REACH = 63;

export const plugin = Object.freeze({
  roleKey: ROLE_KEY,
  palette: ROLE_PALETTE[ROLE_KEY],
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([
      Object.freeze({ from: 370, to: 630, len: 0.14, vol: 0.08, type: 'sine' }),
    ]),
    skills: Object.freeze({
      garden_bloom: Object.freeze([
        ...chime([784, 988, 1318], { step: 0.07, len: 0.25, vol: 0.08 }),
        noise(1200, 3000, 0.2, 0.08),
      ]),
    }),
  }),

  formatTelemetry(telemetry) {
    const plantCount = Number.isFinite(telemetry?.plantCount) ? Math.max(0, Math.trunc(telemetry.plantCount)) : 0;
    const paused = Boolean(telemetry?.paused);
    const sowTicks = Number.isFinite(telemetry?.sowTicksRemaining) ? Math.max(0, telemetry.sowTicksRemaining) : 480;
    return `荆棘 ${plantCount} · ${paused ? '暂停' : `${Math.ceil(sowTicks / TICK_HZ)}秒`}`;
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    const time = Number.isFinite(frame?.time) ? frame.time : (frame?.snapshot?.elapsed ?? 0);

    drawOrbShell(ctx, frame);
    drawOrbHp(ctx, frame);

    ctx.save();
    ctx.rotate(0.12 * Math.sin(5 * time));
    drawLeaf(ctx, 0, -23, -2.65, 1.24, '#80f873');
    drawLeaf(ctx, 0, -23, -0.8, 1.45, '#a2ff67');
    circle(ctx, -2, -25, 4, '#ffe68c');
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      poly(ctx, '#c6fc85', 24, -4, 34, 0, 24, 4);
    }
    ctx.restore();
  },

  drawUnderlay(ctx, frame) {
    const ball = frame?.ball;
    const thorns = frame?.snapshot?.entities?.thorns;
    if (!ball || ball.alive === false || !Array.isArray(thorns) || thorns.length === 0) return;

    const snapTick = frame?.snapshot?.tick;
    const duplicate = (frame?.snapshot?.balls?.filter((b) => b.roleKey === ROLE_KEY).length ?? 0) > 1;

    for (const s of thorns) {
      if (!s || s.ownerId !== ball.id) continue;
      let ageTicks = null;
      if (Number.isFinite(s.ageTicks)) ageTicks = s.ageTicks;
      else if (Number.isFinite(s.born ?? s.bornTick) && Number.isFinite(snapTick)) {
        ageTicks = Math.max(0, snapTick - (s.born ?? s.bornTick));
      }

      const bloomed = Boolean(s.bloomed) || (ageTicks !== null && ageTicks >= 720);
      const g =
        ageTicks !== null
          ? Math.min(1, ageTicks / 90)
          : s.mature || bloomed
            ? 1
            : Math.max(0, Math.min(1, s.progress ?? 0));
      const triggerRadius = Number.isFinite(s.radius) ? s.radius : BASE_REACH + (bloomed ? 14 : 0);
      const r = Math.max(12, triggerRadius - BALL_RADIUS);

      ctx.save();
      ctx.translate(s.x ?? 0, s.y ?? 0);
      ctx.globalAlpha = 0.35 + 0.65 * g;
      ctx.lineWidth = 2;
      ctx.strokeStyle = g < 1 ? '#6da34f' : '#58ed84';
      ctx.beginPath();
      ctx.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + g * TAU);
      ctx.stroke();

      if (g >= 1) {
        circle(ctx, 0, 0, r, '#22dc5530');
        for (let i = 0; i < 8; i++) {
          ctx.rotate(Math.PI / 4);
          poly(ctx, '#baff73', r - 3, -3, r + 5, 0, r - 3, 3);
          drawLeaf(ctx, r - 2, 3, 2.38, 0.53, '#24bc63');
        }
      }

      ctx.scale(0.35 + 0.65 * g, 0.35 + 0.65 * g);
      drawLeaf(ctx, 0, 7, -2.66, 1.15, '#56dd72');
      drawLeaf(ctx, 0, 6, -0.76, 1.14, '#baff74');
      if (bloomed) {
        for (let j = 0; j < 6; j++) {
          circle(ctx, 9 * Math.cos((j * Math.PI) / 3), 6 + 9 * Math.sin((j * Math.PI) / 3), 5, '#fff0c6');
        }
      }
      circle(ctx, 0, 6, 5, '#ffe184');
      if (duplicate) {
        const slot = s.ownerSlotIndex ?? ball.slotIndex ?? 0;
        label(ctx, String(slot + 1), 0, -7, 'white', 14);
      }
      ctx.restore();
    }
  },

  drawForeground(ctx, frame) {
    const ball = frame?.ball;
    const bloomAnims = frame?.vfx?.bloomAnims;
    if (!ball || !Array.isArray(bloomAnims) || bloomAnims.length === 0) return;

    for (const f of bloomAnims) {
      if (!f || (f.ownerId ?? f.ballId) !== ball.id) continue;
      const duration = f.duration ?? 0.68;
      const t = (f.t ?? f.age ?? 0) / duration;
      if (t < 0 || t >= 1) continue;

      const fx = f.x ?? 0;
      const fy = f.y ?? 0;
      const tx = f.tx ?? f.targetX ?? fx;
      const ty = f.ty ?? f.targetY ?? fy;
      const alpha = 1 - t * t;

      ctx.save();
      ctx.translate(fx, fy);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = GREEN;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(0, -40, tx - fx, ty - fy);
      ctx.stroke();

      ctx.save();
      ctx.translate(tx - fx, ty - fy);
      ctx.rotate(t * 4);
      for (let i = 0; i < 9; i++) {
        ctx.rotate(TAU / 9);
        drawLeaf(ctx, 30, 0, 1.8, 1.4, '#50db67');
        poly(ctx, '#e6ff9d', 30, 0, 41, 6, 29, 9);
      }
      ctx.restore();

      ctx.rotate(t * 1.6);
      ctx.scale(1 + 0.5 * t, 1 + 0.5 * t);
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        circle(ctx, 12, 0, 8, '#ffb2de');
      }
      circle(ctx, 0, 0, 8, '#ffde52');
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = alpha;
      circle(
        ctx,
        fx + ((ball.x ?? fx) - fx) * t,
        fy + ((ball.y ?? fy) - fy) * t - 50 * Math.sin(Math.PI * t),
        5,
        GREEN,
      );
      ctx.restore();
    }
  },
});

export default plugin;
