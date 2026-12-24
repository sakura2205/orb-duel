import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const BASE_HZ = 126;

export const plugin = Object.freeze({
  roleKey: 'plague',
  palette: ROLE_PALETTE.plague,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([
      Object.freeze({ from: BASE_HZ * 1.4, to: BASE_HZ, len: 0.11, vol: 0.075, type: 'sine' }),
    ]),
    cast: Object.freeze({ baseHz: BASE_HZ, mult: 2.3, waveform: 'triangle' }),
  }),

  formatTelemetry(telemetry) {
    const t = telemetry ?? {};
    return (
      '感染 ' +
      (t.infectedCount ?? 0) +
      ' 人 · ' +
      Math.ceil((t.spreadTicksRemaining ?? 0) / 120) +
      ' 秒'
    );
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    const t = frame.time ?? frame.snapshot?.elapsed ?? 0;
    const s = Math.sin(6 * t);
    const accent = frame.rolePalette?.accent ?? ROLE_PALETTE.plague.accent;
    ctx.save();
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    ctx.save();
    ctx.rotate(t);
    for (let i = 0; i < 10; i++) {
      ctx.rotate(Math.PI / 5);
      circle(ctx, 0, -30, 3, accent);
      circle(ctx, 0, -37, 4 + s, accent);
      circle(ctx, 0, -37, 2, '#274206');
    }
    ctx.restore();
    drawOrbHp(ctx, frame);
    ctx.restore();
  },

  drawUnderlay(ctx, { ball }) {
    for (const fog of ball?.roleState?.clouds ?? []) {
      const { x, y, r, warm, left } = fog;
      const f = 1 - warm / 66;
      ctx.save();
      ctx.globalAlpha = Math.min(1, left / 36);
      ring(ctx, x, y, r, warm ? '#b2ff3155' : '#b2ff31bb', 2);
      circle(ctx, x, y, r * f, '#abed2c29');
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4 + (left + warm) / 87;
        const d = (15 + i * 5) * f;
        const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
        circle(ctx, px, py, 16, '#98da2124');
        ring(ctx, px, py, 3 + i % 4, '#d0ff7c99', 1.5);
      }
      ctx.restore();
    }
  },

  drawOverlay(ctx, frame) {
    const { ball, snapshot } = frame;
    if (!ball) return;
    const t = frame.time ?? snapshot?.elapsed ?? 0;
    const accent = frame.rolePalette?.accent ?? ROLE_PALETTE.plague.accent;
    const balls = snapshot?.balls ?? [];

    if (!ball.alive) return;
    const ids = Object.keys(ball.roleState?.hits ?? {}).map(Number);
    const targets = balls.filter((other) => other.alive && ids.includes(other.id));
    if (targets.length === 0) return;
    const mutated = (ball.telemetry?.infectedCount ?? targets.length) > 1;
    const sporeColor = mutated ? '#ff805b' : accent;

    for (const target of targets) {
      ring(ctx, target.x, target.y, 37, accent, 2);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + t * 4;
        circle(ctx, target.x + 37 * Math.cos(a), target.y + 37 * Math.sin(a), 4, sporeColor);
      }
    }
  },
});

export default plugin;
