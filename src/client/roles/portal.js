import { tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { TAU, circle, label, poly } from '../render/primitives.js';
import { drawOrbHp, drawOrbShell } from '../render/orb-base.js';
import { TICK_HZ } from '../../config/constants.js';

const ROLE_KEY = 'portal';
const BEAM_LIFE = 2;

export const plugin = Object.freeze({
  roleKey: ROLE_KEY,
  palette: ROLE_PALETTE[ROLE_KEY],
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([
      Object.freeze({ from: 440, to: 660, len: 0.19, vol: 0.07, type: 'sine' }),
    ]),
    skills: Object.freeze({
      portal_resonate: Object.freeze([tone(996, 1494, 0.16, 0.05)]),
    }),
  }),

  formatTelemetry(telemetry) {
    const gateCount = Number.isFinite(telemetry?.gateCount) ? Math.max(0, Math.trunc(telemetry.gateCount)) : 0;
    const nextGateSeconds = Number.isFinite(telemetry?.nextGateSeconds)
      ? Math.max(0, Math.ceil(telemetry.nextGateSeconds))
      : 3;
    return `传送门 ${gateCount} · ${nextGateSeconds}秒`;
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    const time = Number.isFinite(frame?.time) ? frame.time : (frame?.snapshot?.elapsed ?? 0);

    drawOrbShell(ctx, frame);
    drawOrbHp(ctx, frame);

    ctx.save();
    ctx.rotate(time * 1.7);
    ctx.strokeStyle = '#efdfff';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      ctx.rotate(TAU / 3);
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0.22, 1.85);
      ctx.stroke();
      poly(ctx, '#ebcaff', 26, 0, 34, -5, 43, 0, 34, 5);
      poly(ctx, '#7b24ff', 30, 0, 34, -3, 39, 0, 34, 3);
    }
    ctx.restore();
  },

  drawUnderlay(ctx, frame) {
    const ball = frame?.ball;
    const portals = frame?.snapshot?.entities?.portals;
    if (!ball || ball.alive === false || !Array.isArray(portals) || portals.length === 0) return;

    const time = Number.isFinite(frame?.time) ? frame.time : (frame?.snapshot?.elapsed ?? 0);
    const snapTick = frame?.snapshot?.tick;
    const sprites = frame?.sprites;
    const duplicate = (frame?.snapshot?.balls?.filter((b) => b.roleKey === ROLE_KEY).length ?? 0) > 1;

    for (const p of portals) {
      if (!p || p.ownerId !== ball.id) continue;
      const px = p.x ?? 0;
      const py = p.y ?? 0;
      const slot = p.ownerSlotIndex ?? ball.slotIndex ?? 0;
      let age = time;
      if (Number.isFinite(p.age)) age = p.age;
      else if (Number.isFinite(p.born ?? p.createdTick) && Number.isFinite(snapTick)) {
        age = Math.max(0, (snapTick - (p.born ?? p.createdTick)) / TICK_HZ);
      } else if (Number.isFinite(p.created)) {
        age = Math.max(0, time - p.created);
      }
      const openRatio = Math.min(1, age * 4);
      const scale = 0.55 + 0.45 * openRatio;

      ctx.save();
      ctx.translate(px, py);
      ctx.scale(scale, scale);
      if (sprites?.drawGlow) sprites.drawGlow(ctx, 0, 0, 32, '#9c32ff', 0.32);
      circle(ctx, 0, 0, 27, p.charged ? '#7a39b0' : '#210944');
      if (p.charged) {
        ctx.strokeStyle = '#ffbaff';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, 33 + Math.sin(time * 8) * 3, 0, TAU);
        ctx.stroke();
      }
      ctx.rotate(age * 1.7 + slot * 2);
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        ctx.rotate(TAU / 3);
        ctx.strokeStyle = '#b85bff';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, 25, 0, 1.8);
        ctx.stroke();
        ctx.strokeStyle = '#eabaff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 20, 0.21, 1.43);
        ctx.stroke();
        circle(ctx, 26, 0, 2.6, 'white');
      }
      ctx.restore();

      if (duplicate) {
        label(ctx, String(slot + 1), px, py, '#efe1ff', 15);
      }
    }
  },

  drawEntity(ctx, frame) {
    const ball = frame?.ball;
    const beams = frame?.snapshot?.entities?.beams;
    if (!ball || !Array.isArray(beams) || beams.length === 0) return;

    const time = Number.isFinite(frame?.time) ? frame.time : (frame?.snapshot?.elapsed ?? 0);

    for (const r of beams) {
      if (!r || r.ownerId !== ball.id) continue;
      const ax = r.ax ?? r.aX ?? r.x1 ?? r.fromX ?? r.a?.x ?? r.x ?? 0;
      const ay = r.ay ?? r.aY ?? r.y1 ?? r.fromY ?? r.a?.y ?? r.y ?? 0;
      const zx = r.zx ?? r.zX ?? r.x2 ?? r.toX ?? r.z?.x ?? r.bx ?? ax;
      const zy = r.zy ?? r.zY ?? r.y2 ?? r.toY ?? r.z?.y ?? r.by ?? ay;
      const dx = zx - ax;
      const dy = zy - ay;
      const len = Math.hypot(dx, dy);
      if (len <= 0.5) continue;

      const progress = Number.isFinite(r.progress) ? Math.max(0, Math.min(1, r.progress)) : 0;
      const left = Number.isFinite(r.leftTicks)
        ? Math.max(0, r.leftTicks / TICK_HZ)
        : Math.max(0, r.left ?? (1 - progress) * BEAM_LIFE);

      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.lineCap = 'round';
      ctx.globalAlpha = Math.min(1, left * 4);
      for (const [w, color] of [
        [22, '#7b27ff60'],
        [13, '#b752ff'],
        [5, '#f9ecff'],
      ]) {
        ctx.lineWidth = w;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(len, 0);
        ctx.stroke();
      }
      for (let i = 0; i < 7; i++) {
        circle(
          ctx,
          len * (((i / 7 + (BEAM_LIFE - left) * 1.6) % 1 + 1) % 1),
          6 * Math.cos(time * 18 + i),
          2.5,
          'white',
        );
      }
      ctx.restore();
    }
  },
});

export default plugin;
