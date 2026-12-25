import { chime, noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, poly, label } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

export const plugin = Object.freeze({
  roleKey: 'split',
  palette: ROLE_PALETTE.split,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(520, 780, 0.07, 0.055), tone(780, 1040, 0.07, 0.045, 'sine', 0.05)]),
    skills: Object.freeze({
      split_divide: Object.freeze([
        tone(440, 880, 0.16, 0.1),
        tone(440, 220, 0.16, 0.1),
        noise(2400, 900, 0.06, 0.1),
      ]),
      split_shoot: Object.freeze([
        tone(900, 420, 0.08, 0.06, 'square'),
        tone(760, 360, 0.08, 0.05, 'square', 0.06),
      ]),
      split_merge: Object.freeze([tone(330, 660, 0.2, 0.09), tone(990, 660, 0.2, 0.07)]),
      split_succeed: Object.freeze([
        ...chime([523, 784, 1046], { step: 0.08, len: 0.22, vol: 0.09, type: 'triangle' }),
      ]),
    }),
  }),

  formatTelemetry(telemetry) {
    const t = telemetry ?? {};
    return (
      '子球 ' +
      (t.orbCount ?? 0) +
      ' · ' +
      Math.ceil((t.fissionTicksRemaining ?? 0) / 120) +
      ' 秒'
    );
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    const t = frame.time ?? frame.snapshot?.elapsed ?? 0;
    const accent = frame.rolePalette?.accent ?? ROLE_PALETTE.split.accent;
    ctx.save();
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    ctx.save();
    ctx.rotate(t);
    for (let i = 0; i < 3; i++) {
      ctx.rotate(2.094);
      circle(ctx, 0, -33, 9, accent);
      circle(ctx, 0, -33, 6, '#b98349');
      circle(ctx, -2, -36, 2, 'white');
    }
    ctx.restore();
    drawOrbHp(ctx, frame);
    ctx.restore();
  },

  drawEntity(ctx, frame) {
    const { ball, snapshot, layer } = frame;
    if (!ball) return;
    const accent = frame.rolePalette?.accent ?? ROLE_PALETTE.split.accent;

    if (layer === 'L3a') {
      const subOrbs = snapshot?.entities?.subOrbs ?? [];
      for (const u of subOrbs) {
        if (u.ownerId !== ball.id) continue;
        circle(ctx, u.x, u.y, u.radius ?? 15, accent);
        label(ctx, String(u.hp ?? ''), u.x, u.y, '#512d11', 14);
      }
      return;
    }

    if (layer === 'L4') {
      const shards = snapshot?.entities?.shards ?? [];
      const missiles = snapshot?.entities?.missiles ?? [];
      for (const list of [shards, missiles]) {
        const cells = list.filter((s) => s.ownerId === ball.id && s.kind === 'cell');
        for (const s of cells) {
          const vx = s.vx ?? s.dx ?? 1;
          const vy = s.vy ?? s.dy ?? 0;
          ctx.save();
          ctx.translate(s.x, s.y);
          ctx.rotate(Math.atan2(vy, vx));
          poly(ctx, accent, -30, 0, 0, -8, 0, 8);
          circle(ctx, 0, 0, 8, accent);
          circle(ctx, 1, 0, 4, '#fff');
          ctx.restore();
        }
      }
    }
  },
});

export default plugin;
