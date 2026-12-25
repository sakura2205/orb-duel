import { chime, noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly, label } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

export const plugin = Object.freeze({
  roleKey: 'mirror',
  palette: ROLE_PALETTE.mirror,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(1540, 1500, 0.16, 0.05), tone(2310, 2280, 0.1, 0.025)]),
    skills: Object.freeze({
      mirror_summon: Object.freeze([...chime([1100, 1650, 2200], { step: 0.05, len: 0.3, vol: 0.07 })]),
      mirror_swap: Object.freeze([tone(2200, 700, 0.14, 0.09), tone(700, 2200, 0.14, 0.09, 'sine', 0.1)]),
      mirror_shatter: Object.freeze([
        noise(5200, 1800, 0.25, 0.18),
        ...chime([2600, 3100, 2050, 3500], { step: 0.03, len: 0.12, vol: 0.05, type: 'triangle' }),
      ]),
    }),
  }),

  formatTelemetry(telemetry) {
    const t = telemetry ?? {};
    return (t.mirrorActive ? '镜像中' : '映照') + ' · ' + Math.ceil((t.castTicksRemaining ?? 0) / 120) + ' 秒';
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    ctx.save();
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    ctx.save();
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      poly(ctx, '#cbfaff', -7, -28, 0, -45, 7, -28);
      poly(ctx, '#73b1eb', 0, -29, 0, -45, 7, -28);
    }
    ctx.restore();
    drawOrbHp(ctx, frame);
    ctx.restore();
  },

  drawEntity(ctx, frame) {
    const { ball, snapshot, layer } = frame;
    if (!ball) return;

    if (layer === 'L3a') {
      const accent = frame.rolePalette?.accent ?? ROLE_PALETTE.mirror.accent;
      const mirrors = snapshot?.entities?.mirrors ?? [];
      for (const m of mirrors) {
        if (m.ownerId !== ball.id) continue;
        const r = m.radius ?? 28;
        circle(ctx, m.x, m.y, r, '#a8f4ff55');
        ring(ctx, m.x, m.y, r - 1, accent, 2);
        label(ctx, '映', m.x, m.y, '#fff', 18);
      }
      return;
    }

    if (layer === 'L4') {
      const shards = snapshot?.entities?.shards ?? [];
      const missiles = snapshot?.entities?.missiles ?? [];
      for (const list of [shards, missiles]) {
        for (const s of list) {
          if (s.ownerId !== ball.id || s.kind !== 'glass') continue;
          const vx = s.vx ?? s.dx ?? 1;
          const vy = s.vy ?? s.dy ?? 0;
          ctx.save();
          ctx.translate(s.x, s.y);
          ctx.rotate(Math.atan2(vy, vx));
          poly(ctx, '#c3f6ff', 12, 0, -8, -6, -4, 5);
          ctx.restore();
        }
      }
    }
  },
});

export default plugin;
