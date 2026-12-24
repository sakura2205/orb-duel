import { ROLE_PALETTE } from '../design/palette.js';
import { TAU, circle, poly, line } from '../render/primitives.js';
import { drawOrbHp, drawOrbShell } from '../render/orb-base.js';
import { BALL_RADIUS } from '../../config/constants.js';

const ROLE_KEY = 'time';
const AMBER = '#ffbf38';
const TIME_CYCLE = 750;

function drawDial(ctx, r, part) {
  ctx.save();
  ctx.strokeStyle = '#a86c17';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.stroke();
  for (let i = 0; i < 12; i++) {
    ctx.rotate(Math.PI / 6);
    ctx.fillStyle = i % 3 ? '#ffcb65' : '#fff8c4';
    ctx.fillRect(-1.5, -r + 1, 3, i % 3 ? 4 : 7);
  }
  const clamped = Math.max(0, Math.min(1, part));
  if (clamped > 0) {
    ctx.strokeStyle = '#fff6bb';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r + 3, -Math.PI / 2, -Math.PI / 2 + TAU * clamped);
    ctx.stroke();
  }
  ctx.restore();
}

function pointXY(pt) {
  if (Array.isArray(pt)) return [pt[0], pt[1]];
  if (pt && typeof pt === 'object') return [pt.x, pt.y];
  return [NaN, NaN];
}

export const plugin = Object.freeze({
  roleKey: ROLE_KEY,
  palette: ROLE_PALETTE[ROLE_KEY],
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([
      Object.freeze({ from: 960, to: 680, len: 0.1, vol: 0.065, type: 'triangle' }),
    ]),
  }),

  formatTelemetry(telemetry) {
    const markTicks = telemetry?.markTicksRemaining ?? null;
    if (markTicks !== null && Number.isFinite(markTicks)) {
      const pendingHeal = Number.isFinite(telemetry?.pendingHeal)
        ? Math.max(0, Math.trunc(telemetry.pendingHeal))
        : 0;
      const prefix = pendingHeal > 0 ? `回血 +${pendingHeal} · ` : '';
      return `${prefix}回溯 ${(Math.ceil(Math.max(0, markTicks) / 12) / 10).toFixed(1)} 秒`;
    }
    const paused = Boolean(telemetry?.paused);
    const rewindTicks = Number.isFinite(telemetry?.rewindTicksRemaining)
      ? Math.max(0, telemetry.rewindTicksRemaining)
      : TIME_CYCLE;
    return `时印 ${paused ? '暂停' : `${(Math.ceil(rewindTicks / 12) / 10).toFixed(1)} 秒`}`;
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    const ball = frame?.ball ?? {};
    const time = Number.isFinite(frame?.time) ? frame.time : (frame?.snapshot?.elapsed ?? 0);
    drawOrbShell(ctx, frame, { useGoldFace: true });
    drawOrbHp(ctx, frame);

    const rewindTicks = Number.isFinite(ball.telemetry?.rewindTicksRemaining)
      ? Math.max(0, ball.telemetry.rewindTicksRemaining)
      : TIME_CYCLE;
    const sandRatio = Math.max(0, Math.min(1, 1 - rewindTicks / TIME_CYCLE));
    const hasMark = (ball.telemetry?.markTicksRemaining ?? null) !== null;

    ctx.save();
    poly(ctx, '#bd7520', -4, -33, -4, -42, 4, -42, 4, -33);
    poly(ctx, '#ffe78f', -8, -43, 8, -43, 8, -38, -8, -38);
    drawDial(ctx, 35, sandRatio);
    ctx.rotate(hasMark ? -time * 6 : time * 2);
    poly(ctx, '#fff6cb', -3, -28, 0, -40, 3, -28);
    ctx.restore();
  },

  drawUnderlay(ctx, frame) {
    const ball = frame?.ball;
    const wire = ball?.roleState?.wire;
    if (wire && ball.alive) {
      const { vertical, at, warm, left } = wire;
      const length = vertical ? frame.snapshot.height : frame.snapshot.width;
      const color = warm ? '#ffce5666' : '#ffe296';
      ctx.save();
      if (vertical) ctx.translate(at, 0);
      else { ctx.translate(0, at); ctx.rotate(-Math.PI / 2); }
      line(ctx, 0, 0, 0, length, '#ffb82c33', 10);
      line(ctx, 0, 0, 0, length, color, 2);
      for (let i = 0; i < length; i += 20) {
        const size = i % 100 ? 4 : 9;
        line(ctx, -size, i, size, i, color, 2);
      }
      ctx.translate(0, length / 2);
      circle(ctx, 0, 0, 21, '#342409');
      drawDial(ctx, 20, left / 360);
      ctx.restore();
    }
    const timeMarks = frame?.snapshot?.entities?.timeMarks;
    if (!ball || ball.alive === false || !Array.isArray(timeMarks) || timeMarks.length === 0) return;

    const time = Number.isFinite(frame?.time) ? frame.time : (frame?.snapshot?.elapsed ?? 0);
    const balls = frame?.snapshot?.balls;

    for (const m of timeMarks) {
      if (!m || m.ownerId !== ball.id) continue;
      const target =
        m.targetId != null && Array.isArray(balls)
          ? balls.find((b) => b.id === m.targetId && b.alive !== false)
          : null;
      if (m.targetId != null && !target) continue;

      const mx = m.x ?? 0;
      const my = m.y ?? 0;
      const tx = target?.x ?? m.targetX ?? mx;
      const ty = target?.y ?? m.targetY ?? my;
      const part = Math.max(0, Math.min(1, 1 - (m.progress ?? 0)));

      ctx.save();
      ctx.strokeStyle = '#ffd47975';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 6]);
      ctx.lineDashOffset = -time * 45;
      ctx.beginPath();
      let started = false;
      if (Array.isArray(m.path) && m.path.length > 0) {
        for (const pt of m.path) {
          const [px, py] = pointXY(pt);
          if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
          if (!started) {
            ctx.moveTo(px, py);
            started = true;
          } else {
            ctx.lineTo(px, py);
          }
        }
      }
      if (!started) ctx.moveTo(mx, my);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.translate(mx, my);
      circle(ctx, 0, 0, 34, '#2b1d0ade');
      drawDial(ctx, 34, part);
      ctx.strokeStyle = AMBER;
      ctx.lineCap = 'round';
      ctx.lineWidth = 3;
      ctx.rotate(TAU * part);
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.lineTo(0, 0);
      ctx.lineTo(14, 6);
      ctx.stroke();
      circle(ctx, 0, 0, 4, '#fff2b7');
      ctx.restore();

      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(-time * 3);
      ctx.lineWidth = 3;
      ctx.strokeStyle = AMBER;
      for (let k = 0; k < 3; k++) {
        ctx.rotate(TAU / 3);
        ctx.beginPath();
        ctx.arc(0, 0, 43, 0, 1.2);
        ctx.stroke();
        poly(ctx, '#fff2c0', 40, -6, 46, -6, 43, 4);
      }
      ctx.restore();
    }
  },

  drawForeground(ctx, frame) {
    const ball = frame?.ball;
    const echoes = frame?.vfx?.echoes;
    if (!ball || !Array.isArray(echoes) || echoes.length === 0) return;

    for (const e of echoes) {
      if (!e || (e.ownerId ?? e.ballId) !== ball.id) continue;
      const duration = e.duration ?? 0.46;
      const f = (e.t ?? e.age ?? 0) / duration;
      if (f < 0 || f >= 1) continue;

      const path =
        Array.isArray(e.path) && e.path.length > 0
          ? e.path
          : [
              [e.toX ?? e.x ?? 0, e.toY ?? e.y ?? 0],
              [e.fromX ?? e.x ?? 0, e.fromY ?? e.y ?? 0],
            ];

      ctx.save();
      for (let i = 0; i < 8; i++) {
        const k = Math.floor((1 - f) * (path.length - 1)) + i * 2;
        if (k < path.length) {
          const [px, py] = pointXY(path[k]);
          if (Number.isFinite(px) && Number.isFinite(py)) {
            ctx.globalAlpha = (1 - f) * (1 - i / 8) * 0.58;
            circle(ctx, px, py, Math.max(2, BALL_RADIUS - i * 2), '#ffda75');
          }
        }
      }
      const [anchorX, anchorY] = pointXY(path[0]);
      if (Number.isFinite(anchorX) && Number.isFinite(anchorY)) {
        ctx.globalAlpha = 1 - f;
        ctx.translate(anchorX, anchorY);
        ctx.rotate(-f * 3);
        drawDial(ctx, 39 + f * 50, 1 - f);
      }
      ctx.restore();
    }
  },
});

export default plugin;
