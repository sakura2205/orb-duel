import { ROLE_PALETTE } from '../design/palette.js';
import { ring, poly, line } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

export const plugin = Object.freeze({
  roleKey: 'origami',
  palette: ROLE_PALETTE.origami,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([Object.freeze({ from: 760, to: 520, len: 0.1, vol: 0.07, type: 'sine' })]),
    cast: Object.freeze({ baseHz: 640, mult: 1.65, waveform: 'noise' }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    if (t?.warningTicks > 0) return '折叠预警 ' + (t.warningTicks / 120).toFixed(1) + ' 秒';
    return '折痕 ' + (t?.folds ?? 0) + '/3';
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    // 珍珠白纸鹤折翼外廓
    const flap = Math.sin(t * 4) * 3;
    poly(ctx, '#dcd5c7', -36, -6 + flap, -16, -24, -14, 14);
    poly(ctx, '#ffffff', 36, -6 - flap, 16, -24, 14, 14);
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    // 内部折纸菱纹
    poly(ctx, '#fffdf8aa', 0, -24, 18, 0, 0, 24, -18, 0);
    line(ctx, -18, 0, 18, 0, '#b9c6d699', 1.5);
    line(ctx, 0, -24, 0, 24, '#b9c6d699', 1.5);
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball, snapshot, time = 0 }) {
    const rs = ball.roleState;
    ctx.save();
    // 已留存的折痕（最多 3 条）
    const unfolding = rs.unfoldAt != null;
    for (const fold of rs.folds ?? []) {
      const pulse = unfolding ? 0.65 + 0.35 * Math.sin(time * 32) : 0.7;
      ctx.globalAlpha = pulse;
      line(ctx, fold.x1, fold.y1, fold.x2, fold.y2, unfolding ? '#ffea80' : '#d8e6f8', unfolding ? 5 : 3);
      line(ctx, fold.x1, fold.y1, fold.x2, fold.y2, '#ffffff', 1.5);
    }
    // 预警折痕（1 秒虚线预告）
    if (rs.pending) {
      const p = rs.pending;
      const rem = Math.max(0, (p.warnUntil - snapshot.tick) / 120);
      ctx.globalAlpha = 0.55 + 0.45 * Math.sin(time * 18);
      ctx.setLineDash([10, 8]);
      line(ctx, p.x1, p.y1, p.x2, p.y2, '#ffea80', 3.5);
      ctx.setLineDash([]);
      // 指示被折叠一侧的法线箭头
      const ax = p.cx + p.nx * p.side * 34;
      const ay = p.cy + p.ny * p.side * 34;
      line(ctx, ax, ay, p.cx, p.cy, '#f2eee6cc', 2.5);
      ring(ctx, p.cx, p.cy, 12 + rem * 18, '#f2eee6aa', 2);
    }
    ctx.restore();
  },
  drawEntity(ctx, { ball, snapshot }) {
    const rs = ball.roleState;
    for (const fl of rs.flashes ?? []) {
      const p = Math.min(1, (snapshot.tick - fl.tick) / 48);
      ctx.save();
      ctx.globalAlpha *= 1 - p;
      if (fl.kind === 'tear') {
        line(ctx, fl.x1, fl.y1, fl.x2, fl.y2, '#ffea80', 12 * (1 - p));
        line(ctx, fl.x1, fl.y1, fl.x2, fl.y2, '#ffffff', 4 * (1 - p));
      } else {
        ring(ctx, fl.x, fl.y, 44 * (1 - p * 0.5), '#f2eee6', 4);
      }
      ctx.restore();
    }
  },
});

export default plugin;
