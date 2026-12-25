import { noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { ring, poly, line } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const TIER_COLORS = Object.freeze(['#ffe88a', '#ffd24d', '#ffae33', '#ffffff', '#fff6c2']);

function drawStar(ctx, x, y, r, color) {
  poly(ctx, color, x, y - r, x + r * 0.28, y - r * 0.28, x + r, y, x + r * 0.28, y + r * 0.28, x, y + r, x - r * 0.28, y + r * 0.28, x - r, y, x - r * 0.28, y - r * 0.28);
}

export const plugin = Object.freeze({
  roleKey: 'lux',
  palette: ROLE_PALETTE.lux,
  portrait: Object.freeze({ scale: 2.72, offsetX: 160, offsetY: 164 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(760, 1120, 0.11, 0.06), tone(1520, 2240, 0.08, 0.025)]),
    skills: Object.freeze({
      'lux_laser:warn': Object.freeze([tone(660, 1320, 0.3, 0.05), tone(990, 1980, 0.3, 0.035)]),
      'lux_laser:fire': Object.freeze([
        tone(2600, 420, 0.3, 0.1, 'sawtooth'),
        tone(1760, 1740, 0.4, 0.07),
        noise(6000, 2400, 0.22, 0.1),
      ]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    if ((t?.warningTicks ?? 0) > 0) return '折光预警 ' + ((t.warningTicks ?? 0) / 120).toFixed(2) + ' 秒';
    return '圣光折线 ' + Math.ceil((t?.castTicksRemaining ?? 0) / 120) + ' 秒';
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;

    // 外环旋转圣光棱镜菱片
    ctx.save();
    ctx.rotate(t * 1.8);
    ring(ctx, 0, 0, 36, '#fff2b8aa', 2);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      poly(ctx, '#ffffff', 0, -43, 5, -34, 0, -29, -5, -34);
      poly(ctx, '#ffd85c', 0, -40, 3, -34, 0, -31, -3, -34);
    }
    ctx.restore();

    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball, snapshot, time = 0 }) {
    const rs = ball.roleState;
    if (!rs.ray) return;
    const segments = rs.ray.segments ?? [];
    const pulse = 0.55 + 0.45 * Math.sin(time * 28);
    ctx.save();
    ctx.setLineDash([10, 7]);
    for (const seg of segments) {
      const col = TIER_COLORS[Math.min(seg.bounce, TIER_COLORS.length - 1)];
      ctx.globalAlpha = 0.45 + 0.35 * pulse;
      line(ctx, seg.x1, seg.y1, seg.x2, seg.y2, col, 2.5 + seg.bounce * 0.6);
      if (seg.bounce > 0) {
        drawStar(ctx, seg.x1, seg.y1, 7 + seg.bounce * 1.5, '#fff6c2');
      }
    }
    ctx.setLineDash([]);
    ctx.restore();
  },
  drawEntity(ctx, { ball, snapshot }) {
    const rs = ball.roleState;
    if (!rs.blast) return;
    const p = Math.min(1, (snapshot.tick - rs.blast.born) / 48);
    const alpha = 1 - p;
    ctx.save();
    ctx.lineCap = 'round';
    for (const seg of rs.blast.segments ?? []) {
      const tier = Math.min(seg.bounce, TIER_COLORS.length - 1);
      const outerCol = TIER_COLORS[tier];
      const baseW = 10 + seg.bounce * 3.5;
      ctx.globalAlpha = alpha * 0.5;
      line(ctx, seg.x1, seg.y1, seg.x2, seg.y2, outerCol, baseW * (1.2 - p * 0.5));
      ctx.globalAlpha = alpha;
      line(ctx, seg.x1, seg.y1, seg.x2, seg.y2, '#ffffff', (baseW * 0.42) * (1 - p * 0.4));
      if (seg.bounce > 0) {
        drawStar(ctx, seg.x1, seg.y1, (14 + seg.bounce * 3) * (1 - p * 0.3), '#ffffff');
        ring(ctx, seg.x1, seg.y1, 10 + 22 * p, outerCol, 2.5 * alpha);
      }
    }
    ctx.restore();
  },
});

export default plugin;
