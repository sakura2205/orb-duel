import { noise, tone } from '../audio/voices.js';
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
  poly(ctx, '#f2e8ff', -16, -2.5, 18, 0, -16, 2.5);
  poly(ctx, '#b894ff', -16, 0, 18, 0, -16, 2.5);
  circle(ctx, -17, 0, 5.5, '#9f5bff');
  circle(ctx, -17, 0, 2.4, '#1a082e');
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'stitch',
  palette: ROLE_PALETTE.stitch,
  portrait: Object.freeze({ scale: 2.72, offsetX: 160, offsetY: 164 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(420, 280, 0.11, 0.075, 'triangle')]),
    skills: Object.freeze({
      'stitch_needle:shoot': Object.freeze([tone(2400, 1300, 0.09, 0.08, 'triangle'), noise(5200, 2600, 0.07, 0.08)]),
      'stitch_needle:pin': Object.freeze([tone(1500, 1450, 0.06, 0.06, 'square'), noise(2600, 1200, 0.04, 0.09)]),
      'stitch_needle:cut': Object.freeze([noise(6200, 3600, 0.06, 0.12)]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '缝针 ' + (t?.pins ?? 0) + '/4 · 丝线 ' + (t?.threads ?? 0);
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    const sway = Math.sin(t * 5);

    // 背后斜插的巨型银刃缝魂针（右上针尖 → 左下发光针眼）与飘逸暗紫魂线
    ctx.save();
    ctx.strokeStyle = '#c88dffaa';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-34, 34);
    ctx.bezierCurveTo(-46, 18 + sway * 5, -42, -14, -26, -28);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(34, 32);
    ctx.bezierCurveTo(45, 14 - sway * 5, 42, -16, 26, -28);
    ctx.stroke();

    // 斜穿主巨针
    ctx.save();
    ctx.rotate(-Math.PI / 4);
    poly(ctx, '#efe5ff', -44, -3.5, 48, 0, -44, 3.5);
    poly(ctx, '#9f72e8', -44, 0, 48, 0, -44, 3.5);
    circle(ctx, -44, 0, 7, '#a85cff');
    circle(ctx, -44, 0, 3, '#170728');
    ctx.restore();
    ctx.restore();

    // 头顶古董魂线轴冠饰
    ctx.save();
    ctx.translate(0, -34 + sway * 1.5);
    ctx.fillStyle = '#4a1b7d';
    ctx.fillRect(-13, -7, 26, 14);
    for (let i = -9; i <= 9; i += 4.5) {
      line(ctx, i, -6, i, 6, '#d8a8ff', 2);
    }
    ctx.fillStyle = '#d4b8ff';
    ctx.fillRect(-17, -10, 34, 4);
    ctx.fillRect(-17, 6, 34, 4);
    ctx.restore();

    // 球体本体与边缘十字缝合线迹
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    ctx.save();
    ctx.strokeStyle = '#e5c6ffbb';
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const x1 = Math.cos(a) * 23;
      const y1 = Math.sin(a) * 23;
      const x2 = Math.cos(a) * 29;
      const y2 = Math.sin(a) * 29;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();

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
      ctx.setLineDash([4, 7]);
      line(ctx, ball.x, ball.y, mid.x, mid.y, '#9f5bff55', 1.5);
      ctx.setLineDash([]);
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
        pin.wall === 'slope' ? pin.angle
          : pin.wall === 'left' ? Math.PI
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
