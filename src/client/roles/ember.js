import { noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, linePt, poly } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

// 沿实际命中多边形采样，火舌上窜后逐渐熄灭，余烬继续升空。
function drawFireLoop(ctx, coords, flash) {
  const progress = Math.min(1, (flash.t ?? 0) / (flash.duration ?? 0.85));
  const intensity = Math.min(1, 0.4 + progress * 5) * (1 - progress ** 2);
  ctx.save();
  ctx.globalAlpha *= 1 - progress ** 2;
  poly(ctx, '#ff511e88', ...coords);
  let sample = 0;
  for (let i = 0; i < coords.length; i += 2) {
    const j = (i + 2) % coords.length;
    const a = { x: coords[i], y: coords[i + 1] };
    const b = { x: coords[j], y: coords[j + 1] };
    const count = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 10);
    if (!count) continue;
    linePt(ctx, a, b, '#ff390070', 22 * intensity);
    linePt(ctx, a, b, '#ffb52b', 7 * intensity);
    for (let k = 0; k < count; k++, sample++) {
      const x = a.x + (b.x - a.x) * k / count;
      const y = a.y + (b.y - a.y) * k / count;
      const phase = sample * 2.4 + progress * 19;
      const h = (30 + 12 * Math.sin(phase)) * intensity;
      const sway = 8 * Math.cos(phase * 0.7);
      poly(ctx, '#ff540d', x - 8, y, x - 5, y - h * 0.55, x + sway, y - h,
        x + 5, y - h * 0.48, x + 8, y);
      poly(ctx, '#fff19b', x - 5, y, x + sway * 0.42, y - h * 0.65, x + 5, y);
      if (sample % 3 === 0) {
        circle(ctx, x + sway, y - 10 - progress * (45 + sample % 29), 2, '#ffdb62');
      }
    }
  }
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'ember',
  palette: ROLE_PALETTE.ember,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([noise(900, 400, 0.1, 0.07), tone(240, 150, 0.11, 0.06)]),
    skills: Object.freeze({
      ember_loop_detonate: Object.freeze([
        noise(500, 3200, 0.35, 0.2),
        tone(185, 60, 0.4, 0.2, 'triangle'),
        noise(2600, 300, 0.3, 0.14, 0.12),
      ]),
      'skill_hit:ember_burn': Object.freeze([tone(185, 120, 0.1, 0.07, 'triangle'), noise(2800, 1200, 0.12, 0.07)]),
    }),
  }),

  formatTelemetry(telemetry) {
    const t = telemetry ?? {};
    return '火径 ' + (t.trailCount ?? 0);
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    const t = frame.time ?? frame.snapshot?.elapsed ?? 0;
    const s = Math.sin(6 * t);
    ctx.save();
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    for (let i = -1; i <= 1; i++) {
      ctx.save();
      ctx.rotate(0.57 * i);
      poly(ctx, '#ff531a', -14, -19, -8, -34, 0, -29, 5 + s * 6, -49, 14, -21);
      poly(ctx, '#ffd75c', -6, -21, 1, -35 + s * 4, 7, -20);
      ctx.restore();
    }
    drawOrbHp(ctx, frame);
    ctx.restore();
  },

  drawUnderlay(ctx, frame) {
    const { ball, snapshot, vfx } = frame;
    if (!ball) return;
    const t = frame.time ?? snapshot?.elapsed ?? 0;

    ctx.save();
    ctx.lineCap = 'round';

    const flashes = vfx?.loopFlashes ?? [];
    for (const f of flashes) {
      if (f.ownerId !== undefined && f.ownerId !== ball.id && f.ballId !== ball.id) continue;
      if (f.ballId !== undefined && f.ballId !== ball.id && f.ownerId !== ball.id) continue;
      const pts = f.polygon;
      if (!Array.isArray(pts) || pts.length < 3) continue;
      const coords = [];
      for (const p of pts) {
        if (Array.isArray(p)) {
          coords.push(p[0], p[1]);
        } else if (p && typeof p.x === 'number' && typeof p.y === 'number') {
          coords.push(p.x, p.y);
        }
      }
      if (coords.length >= 6) drawFireLoop(ctx, coords, f);
    }

    const flames = (snapshot?.entities?.flames ?? []).filter((f) => f.ownerId === ball.id);
    if (flames.length > 0 && flames[0].x1 != null && flames[0].x2 != null) {
      for (let i = 0; i < flames.length; i++) {
        const seg = flames[i];
        const a = { x: seg.x1, y: seg.y1 };
        const b = { x: seg.x2, y: seg.y2 };
        linePt(ctx, a, b, '#e12d1777', 19);
        linePt(ctx, a, b, '#ff752c', 5);
        const h = 12 + 7 * Math.sin(i + 1 + t * 10);
        poly(ctx, '#ffd274', b.x - 5, b.y, b.x + 3, b.y - h, b.x + 4, b.y);
      }
    } else {
      for (let i = 1; i < flames.length; i++) {
        const a = flames[i - 1];
        const b = flames[i];
        linePt(ctx, a, b, '#e12d1777', 19);
        linePt(ctx, a, b, '#ff752c', 5);
        const h = 12 + 7 * Math.sin(i + t * 10);
        poly(ctx, '#ffd274', b.x - 5, b.y, b.x + 3, b.y - h, b.x + 4, b.y);
      }
    }

    ctx.restore();
  },
});

export default plugin;
