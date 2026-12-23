import { ROLE_PALETTE } from '../design/palette.js';
import { circle, poly, label } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const BASE_HZ = 660;

export const plugin = Object.freeze({
  roleKey: 'split',
  palette: ROLE_PALETTE.split,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([
      Object.freeze({ from: BASE_HZ * 1.4, to: BASE_HZ, len: 0.11, vol: 0.075, type: 'sine' }),
    ]),
    cast: Object.freeze({ baseHz: BASE_HZ, mult: 0.42, waveform: 'triangle' }),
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
          // 群战双发共用弹道，在飞行方向两侧分开绘制，保持判定中心不变。
          const twin = cells.find((other) => other !== s && other.born === s.born
            && other.x === s.x && other.y === s.y && other.vx === vx && other.vy === vy);
          if (twin) ctx.translate(0, s.eid < twin.eid ? -10 : 10);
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
