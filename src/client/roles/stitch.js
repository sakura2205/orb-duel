import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly, line } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function vertexFor(ball, a, b, width, height) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  return {
    x: clamp(mx + (ball.x - mx) * 0.45, 10, width - 10),
    y: clamp(my + (ball.y - my) * 0.45, 10, height - 10),
  };
}

function drawNeedleIcon(ctx, x, y, angle, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  poly(ctx, '#e8d8ff', -14, -2, 16, 0, -14, 2);
  circle(ctx, -15, 0, 4.5, '#9f5bff');
  circle(ctx, -15, 0, 2, '#1a0a2e');
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'stitch',
  palette: ROLE_PALETTE.stitch,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([Object.freeze({ from: 420, to: 280, len: 0.11, vol: 0.075, type: 'triangle' })]),
    cast: Object.freeze({ baseHz: 520, mult: 1.85, waveform: 'triangle' }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '缝针 ' + (t?.pins ?? 0) + '/4 · 丝线 ' + (t?.threads ?? 0);
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    // 交叉缝魂针与暗紫丝环
    ctx.save();
    ctx.rotate(t * 0.9);
    ring(ctx, 0, 0, 33, '#b87cff66', 2);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.strokeStyle = '#d4aaff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 24, Math.sin(a) * 24);
      ctx.lineTo(Math.cos(a + 0.45) * 32, Math.sin(a + 0.45) * 32);
      ctx.stroke();
    }
    ctx.restore();
    drawNeedleIcon(ctx, 20, -16, -Math.PI / 4, 0.72);
    drawNeedleIcon(ctx, -20, 16, (3 * Math.PI) / 4, 0.72);
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball, snapshot }) {
    const rs = ball.roleState;
    const pins = rs.pins ?? [];
    if (pins.length < 2) return;
    const w = snapshot.width || 1000;
    const h = snapshot.height || 520;
    ctx.save();
    for (let i = 0; i < pins.length - 1; i++) {
      const a = pins[i];
      const b = pins[i + 1];
      const mid = vertexFor(ball, a, b, w, h);
      // 牵引虚线（展示丝线角度随缝魂师移动变化）
      ctx.setLineDash([4, 7]);
      line(ctx, ball.x, ball.y, mid.x, mid.y, '#9f5bff55', 1.5);
      ctx.setLineDash([]);
      // 暗紫色主丝线
      line(ctx, a.x, a.y, mid.x, mid.y, '#7b2fff99', 7);
      line(ctx, mid.x, mid.y, b.x, b.y, '#7b2fff99', 7);
      line(ctx, a.x, a.y, mid.x, mid.y, '#e4c2ff', 2.2);
      line(ctx, mid.x, mid.y, b.x, b.y, '#e4c2ff', 2.2);
      circle(ctx, mid.x, mid.y, 4, '#d9a8ff');
    }
    ctx.restore();
  },
  drawEntity(ctx, { ball, snapshot }) {
    const rs = ball.roleState;
    for (const pin of rs.pins ?? []) {
      const angle =
        pin.wall === 'left' ? Math.PI
          : pin.wall === 'right' ? 0
            : pin.wall === 'top' ? -Math.PI / 2
              : Math.PI / 2;
      ring(ctx, pin.x, pin.y, 11, '#a962ff', 2);
      drawNeedleIcon(ctx, pin.x, pin.y, angle, 0.95);
    }
    for (const needle of rs.needles ?? []) {
      line(
        ctx,
        needle.x - Math.cos(needle.angle) * 26,
        needle.y - Math.sin(needle.angle) * 26,
        needle.x,
        needle.y,
        '#b87cffaa',
        3,
      );
      drawNeedleIcon(ctx, needle.x, needle.y, needle.angle, 1.05);
    }
    for (const fl of rs.flashes ?? []) {
      const p = Math.min(1, (snapshot.tick - fl.tick) / 26);
      ctx.save();
      ctx.globalAlpha *= 1 - p;
      ring(ctx, fl.x, fl.y, 20 + 28 * p, '#d49eff', 3.5 * (1 - p));
      ctx.restore();
    }
  },
});

export default plugin;
