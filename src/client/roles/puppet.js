import { chime, noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, line, linePt, poly } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

export const plugin = Object.freeze({
  roleKey: 'puppet',
  palette: ROLE_PALETTE.puppet,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(660, 650, 0.12, 0.06, 'triangle')]),
    skills: Object.freeze({
      puppet_link: Object.freeze([
        ...chime([330, 440, 554], { step: 0.07, len: 0.2, vol: 0.09, type: 'triangle' }),
      ]),
      puppet_transfer: Object.freeze([tone(880, 870, 0.08, 0.075, 'triangle')]),
      puppet_snap: Object.freeze([tone(1500, 160, 0.12, 0.1, 'sawtooth'), noise(3000, 700, 0.1, 0.12)]),
    }),
  }),

  formatTelemetry(telemetry) {
    const t = telemetry ?? {};
    return '牵线 · ' + Math.ceil((t.castTicksRemaining ?? 0) / 120) + ' 秒';
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    const t = frame.time ?? frame.snapshot?.elapsed ?? 0;
    const s = Math.sin(6 * t);
    const accent = frame.rolePalette?.accent ?? ROLE_PALETTE.puppet.accent;
    ctx.save();
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    ctx.save();
    ctx.rotate(0.13 * s);
    for (const x of [-25, -12, 12, 25]) {
      line(ctx, x, -37, x * 0.8, -15, '#e6c7ff', 2);
      circle(ctx, x, -37, 3, accent);
    }
    ctx.fillStyle = '#ddadff';
    ctx.fillRect(-32, -40, 64, 5);
    poly(ctx, accent, 0, -45, 7, -36, 0, -29, -7, -36);
    ctx.restore();
    drawOrbHp(ctx, frame);
    ctx.restore();
  },

  drawUnderlay(ctx, { ball, snapshot }) {
    const sweep = ball?.roleState?.sweep;
    if (!sweep) return;
    for (const id of sweep.ids) {
      const t = snapshot.balls.find(b => b.id === id);
      if (t) {
        linePt(ctx, ball, t, '#db98ff99', 2);
        ring(ctx, t.x, t.y, 34, '#df9fff', 2);
      }
    }
    ctx.save();
    ctx.translate(ball.x, ball.y);
    ctx.rotate(sweep.angle);
    const r = sweep.reach;
    for (const sign of [-1, 1]) {
      poly(ctx, '#ae55ff30', 0,0, sign*r,0, sign*r*0.99,-sign*sweep.sign*r*0.12);
      circle(ctx, sign*r, 0, 6, '#e7baff');
    }
    line(ctx, -r, 0, r, 0, '#ac54ff77', 7);
    line(ctx, -r, 0, r, 0, '#ebcaff', 2);
    ctx.restore();
  },

  drawOverlay(ctx, frame) {
    const { ball, snapshot, visualFlags } = frame;
    if (!ball) return;
    const links = snapshot?.entities?.links ?? [];
    if (links.length === 0) return;

    const ballsById = new Map();
    for (const b of snapshot?.balls ?? []) {
      if (b.alive) ballsById.set(b.id, b);
    }
    const t = frame.time ?? snapshot?.elapsed ?? 0;
    const shakeEnabled = Boolean(visualFlags?.puppetTensionShake);

    ctx.save();
    ctx.lineCap = 'round';
    for (const link of links) {
      if (link.ownerId !== ball.id) continue;
      const a = ballsById.get(link.aId);
      const b = ballsById.get(link.bId);
      if (!a || !b) continue;

      const tension = Math.max(0, Math.min(1, link.tensionRatio ?? 0));
      if (shakeEnabled && tension > 0) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const amp = tension * tension * 9 * Math.sin(t * 54 + (link.eid ?? 0));
        const cx = (a.x + b.x) / 2 + nx * amp;
        const cy = (a.y + b.y) / 2 + ny * amp;

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(cx, cy, b.x, b.y);
        ctx.strokeStyle = tension > 0.78 ? '#ff4f9aaa' : '#9a4bf8aa';
        ctx.lineWidth = 7;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(cx, cy, b.x, b.y);
        ctx.strokeStyle = '#f6ccff';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        linePt(ctx, a, b, '#9a4bf8aa', 7);
        linePt(ctx, a, b, '#f6ccff', 2);
      }

      linePt(ctx, ball, a, '#dd95ff77', 2);
      linePt(ctx, ball, b, '#dd95ff77', 2);
      ring(ctx, a.x, a.y, 33, '#d787ff', 2);
      ring(ctx, b.x, b.y, 33, '#d787ff', 2);
    }
    ctx.restore();
  },
});

export default plugin;
