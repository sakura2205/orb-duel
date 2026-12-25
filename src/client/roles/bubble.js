import { noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, line } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

function drawSoapBubble(ctx, x, y, r, giant, t) {
  const wobble = 1 + Math.sin(t * 7 + x * 0.05) * 0.04;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(wobble, 2 - wobble);
  circle(ctx, 0, 0, r, giant ? '#ff94d448' : '#ff94d430');
  ring(ctx, 0, 0, r, giant ? '#ffd6f0' : '#ff94d4cc', giant ? 3.5 : 2.2);
  if (giant) ring(ctx, 0, 0, r - 4, '#8cf5ff88', 2);
  // 肥皂泡虹彩高光弧
  ctx.strokeStyle = '#ffffffcc';
  ctx.lineWidth = giant ? 3.2 : 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.72, -Math.PI * 0.85, -Math.PI * 0.42);
  ctx.stroke();
  circle(ctx, -r * 0.35, -r * 0.35, giant ? 5 : 3, '#ffffffdd');
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'bubble',
  palette: ROLE_PALETTE.bubble,
  portrait: Object.freeze({ scale: 2.72, offsetX: 160, offsetY: 164 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(640, 880, 0.12, 0.07)]),
    skills: Object.freeze({
      'bubble_pop:blow': Object.freeze([tone(420, 980, 0.22, 0.08)]),
      'bubble_pop:trap': Object.freeze([tone(300, 900, 0.14, 0.1), tone(900, 700, 0.1, 0.06, 'sine', 0.14)]),
      'bubble_pop:merge': Object.freeze([tone(260, 520, 0.25, 0.11), tone(390, 780, 0.25, 0.08, 'sine', 0.08)]),
      'bubble_pop:pop': Object.freeze([tone(1100, 2200, 0.04, 0.11), noise(3500, 2000, 0.04, 0.07)]),
      'bubble_pop:giant_pop': Object.freeze([
        tone(420, 1300, 0.06, 0.16),
        noise(1800, 300, 0.22, 0.18),
        tone(160, 60, 0.2, 0.16),
      ]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '泡泡 ' + (t?.bubbles ?? 0) + (t?.giants > 0 ? ' · 巨泡 ' + t.giants : '');
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    const float = Math.sin(t * 5) * 3;

    // 顶部霞光金泡泡棒与浮空小泡泡群
    line(ctx, 0, -24, 0, -34, '#ffd9ef', 3);
    circle(ctx, 0, -40, 8, '#ff94d455');
    ring(ctx, 0, -40, 8, '#ffffff', 2.4);

    drawSoapBubble(ctx, -35, -8 + float, 9, false, t);
    drawSoapBubble(ctx, 36, 6 - float, 10, false, t + 1);
    drawSoapBubble(ctx, 29, -22 + float * 0.7, 6, false, t + 2);

    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    // 球面高光弧
    ctx.strokeStyle = '#ffffffaa';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 22, -Math.PI * 0.82, -Math.PI * 0.45);
    ctx.stroke();
    drawOrbHp(ctx, frame);
  },
  drawEntity(ctx, { ball, snapshot, time = 0 }) {
    const rs = ball.roleState;
    for (const b of rs.bubbles ?? []) {
      const r = b.trappedId != null ? Math.max(b.r, 38) : b.r;
      drawSoapBubble(ctx, b.x, b.y, r, b.giant, time);
    }
    for (const pop of rs.pops ?? []) {
      const p = Math.min(1, (snapshot.tick - pop.tick) / 36);
      ctx.save();
      ctx.globalAlpha *= 1 - p;
      ring(ctx, pop.x, pop.y, pop.r * p, pop.giant ? '#8cf5ff' : '#ff94d4', (pop.giant ? 6 : 4) * (1 - p));
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const d = pop.r * 0.75 * p;
        circle(ctx, pop.x + Math.cos(a) * d, pop.y + Math.sin(a) * d, (pop.giant ? 5 : 3.5) * (1 - p), '#ffd6f0');
      }
      ctx.restore();
    }
  },
});

export default plugin;
