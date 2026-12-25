import { tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly, drawBee } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

export const plugin = Object.freeze({
  roleKey: 'hive',
  palette: ROLE_PALETTE.hive,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([
      tone(210, 190, 0.1, 0.045, 'sawtooth'),
      tone(225, 205, 0.1, 0.035, 'sawtooth'),
    ]),
    skills: Object.freeze({
      hive_spawn: Object.freeze([
        tone(180, 260, 0.35, 0.07, 'sawtooth'),
        tone(191, 275, 0.35, 0.06, 'sawtooth'),
        tone(240, 200, 0.25, 0.05, 'sawtooth', 0.2),
      ]),
      hive_sting: Object.freeze([tone(1900, 2600, 0.06, 0.075, 'sawtooth')]),
      'deployable_destroyed:bee': Object.freeze([tone(300, 90, 0.12, 0.06, 'sawtooth')]),
    }),
  }),

  formatTelemetry(telemetry) {
    const t = telemetry ?? {};
    return '蜂群 · ' + Math.ceil((t.hatchTicksRemaining ?? 0) / 120) + ' 秒';
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    const t = frame.time ?? frame.snapshot?.elapsed ?? 0;
    const s = Math.sin(6 * t);
    ctx.save();
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    poly(ctx, '#ffcc30', -18, -21, -23, -40, -9, -31, 0, -46, 9, -31, 23, -40, 18, -21);
    circle(ctx, 0, -30, 4, '#c03221');
    drawBee(ctx, 32, 6 * s, 0.2);
    drawBee(ctx, -31, -5 * s, 3);
    drawOrbHp(ctx, frame);
    ctx.restore();
  },

  drawUnderlay(ctx, frame) {
    const { ball, snapshot } = frame;
    if (!ball) return;
    const pools = snapshot?.entities?.honey ?? [];
    for (const h of pools) {
      if (h.ownerId !== ball.id) continue;
      const r = h.radius ?? 42;
      circle(ctx, h.x, h.y, r, '#ffad1633');
      ring(ctx, h.x, h.y, r, '#ffb433aa', 2);
      for (let j = 0; j < 5; j++) {
        circle(ctx, h.x + 20 * Math.sin(j * 9), h.y + 17 * Math.cos(j * 5), 6, '#ffb41588');
      }
    }
  },

  drawEntity(ctx, frame) {
    if (frame.layer !== 'L3a') return;
    const { ball, snapshot } = frame;
    if (!ball) return;
    const missiles = snapshot?.entities?.missiles ?? [];
    for (const m of missiles) {
      if (m.ownerId !== ball.id || m.kind !== 'bee') continue;
      const vx = m.vx ?? m.dx ?? 1;
      const vy = m.vy ?? m.dy ?? 0;
      drawBee(ctx, m.x, m.y, Math.atan2(vy, vx));
    }
  },
});

export default plugin;
