import { noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { ring, poly, line } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

export const plugin = Object.freeze({
  roleKey: 'origami',
  palette: ROLE_PALETTE.origami,
  portrait: Object.freeze({ scale: 2.6, offsetX: 160, offsetY: 164 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([noise(3200, 2200, 0.06, 0.08)]),
    skills: Object.freeze({
      'origami_fold:crease': Object.freeze([noise(4200, 2600, 0.2, 0.09), noise(2600, 4200, 0.1, 0.06, 0.2)]),
      'origami_fold:fold': Object.freeze([noise(1800, 4800, 0.12, 0.15), noise(5200, 1600, 0.14, 0.16, 0.1)]),
      'origami_fold:crush': Object.freeze([noise(2600, 600, 0.16, 0.16), tone(200, 90, 0.14, 0.1, 'triangle')]),
      'origami_fold:tear': Object.freeze([noise(5600, 900, 0.4, 0.2), noise(4800, 700, 0.35, 0.13, 0.04)]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    if (t?.warningTicks > 0) return '折叠预警 ' + (t.warningTicks / 120).toFixed(1) + ' 秒';
    return '折痕 ' + (t?.folds ?? 0) + '/3';
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    const flap = Math.sin(t * 4.5) * 4;

    // 宽大立体的千纸鹤双翼（受光面纯白 + 背光面珍珠银蓝 + 金色折痕）
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      // 外翼主折面
      poly(ctx, '#d7dde6', 14, -22, 47, -14 + flap, 34, 14 + flap * 0.5, 16, 12);
      // 上半受光折面
      poly(ctx, '#ffffff', 14, -22, 47, -14 + flap, 28, -2 + flap * 0.5);
      // 金色折翼脊线
      line(ctx, 16, -12, 46, -14 + flap, '#e6c670', 1.8);
      ctx.restore();
    }

    // 高昂折纸鹤首冠与尖喙
    poly(ctx, '#ffffff', -11, -22, 0, -45, 11, -22);
    poly(ctx, '#d4dce6', 0, -45, 11, -22, 0, -24);
    poly(ctx, '#f2c96b', -2, -44, 12, -39, 3, -34);

    // 底部锐利折纸尾羽
    poly(ctx, '#dce2eb', -11, 22, 0, 41, 11, 22);
    poly(ctx, '#ffffff', -11, 22, 0, 41, 0, 23);

    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });

    // 球体内部珍珠几何折纸菱面（保持中央 HP 清晰锐利）
    poly(ctx, '#ffffffb8', 0, -25, 22, 0, 0, 25, -22, 0);
    line(ctx, -22, 0, 22, 0, '#b6c3d499', 1.5);
    line(ctx, 0, -25, 0, 25, '#b6c3d499', 1.5);
    line(ctx, -14, -14, 14, 14, '#e6c67066', 1.2);
    line(ctx, 14, -14, -14, 14, '#e6c67066', 1.2);

    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball, snapshot, time = 0 }) {
    const rs = ball.roleState;
    ctx.save();
    const unfolding = rs.unfoldAt != null;
    for (const fold of rs.folds ?? []) {
      const pulse = unfolding ? 0.65 + 0.35 * Math.sin(time * 32) : 0.7;
      ctx.globalAlpha = pulse;
      line(ctx, fold.x1, fold.y1, fold.x2, fold.y2, unfolding ? '#ffea80' : '#d8e6f8', unfolding ? 5 : 3);
      line(ctx, fold.x1, fold.y1, fold.x2, fold.y2, '#ffffff', 1.5);
    }
    if (rs.pending) {
      const p = rs.pending;
      const rem = Math.max(0, (p.warnUntil - snapshot.tick) / 120);
      ctx.globalAlpha = 0.55 + 0.45 * Math.sin(time * 18);
      ctx.setLineDash([10, 8]);
      line(ctx, p.x1, p.y1, p.x2, p.y2, '#ffea80', 3.5);
      ctx.setLineDash([]);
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
