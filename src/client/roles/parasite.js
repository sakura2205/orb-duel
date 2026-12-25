import { noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const MATURE_GROWTH = 600;

function drawLarva(ctx, larva, time) {
  const angle = Math.atan2(larva.vy || 0, larva.vx || 1);
  ctx.save();
  ctx.translate(larva.x, larva.y);
  ctx.rotate(angle);
  for (let i = 2; i >= 0; i--) {
    const wiggle = Math.sin(time * 18 - i * 1.4) * 3;
    circle(ctx, -i * 6, wiggle, 7 - i * 1.5, i === 0 ? '#7aff99' : '#25c852');
  }
  circle(ctx, 4, -2.5, 1.8, '#0b1e10');
  circle(ctx, 4, 2.5, 1.8, '#0b1e10');
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'parasite',
  palette: ROLE_PALETTE.parasite,
  portrait: Object.freeze({ scale: 2.68, offsetX: 160, offsetY: 162 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(310, 210, 0.11, 0.065), noise(700, 300, 0.06, 0.04)]),
    skills: Object.freeze({
      'parasite_infest:implant': Object.freeze([tone(700, 180, 0.14, 0.1), noise(900, 300, 0.14, 0.1)]),
      'parasite_infest:grow': Object.freeze([tone(110, 90, 0.1, 0.17), tone(100, 80, 0.12, 0.15, 'sine', 0.17)]),
      'parasite_infest:burst': Object.freeze([noise(1600, 150, 0.25, 0.22), tone(240, 60, 0.25, 0.14, 'sawtooth')]),
      'parasite_infest:larva': Object.freeze([
        tone(1400, 1900, 0.07, 0.05, 'square'),
        tone(1250, 1750, 0.07, 0.045, 'square', 0.08),
      ]),
      'parasite_infest:siphon': Object.freeze([tone(240, 620, 0.22, 0.08), noise(500, 1500, 0.2, 0.06)]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '宿主 ' + (t?.hosts ?? 0) + ' · 成熟 ' + (t?.maxGrowthPct ?? 0) + '%';
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    const pulse = Math.sin(t * 6);

    // 对称异星镰刀节肢与毒螯（显著区别于瘟疫使的圆点病毒）
    for (const side of [1, -1]) {
      ctx.save();
      ctx.scale(side, 1);
      // 上方大镰刀螯肢（微微开合呼吸）
      ctx.save();
      ctx.rotate(pulse * 0.08);
      poly(ctx, '#0f5c26', 18, -12, 37, -26, 44, -8, 35, -14, 25, -2);
      poly(ctx, '#8dffaa', 22, -12, 36, -23, 41, -11, 34, -15, 25, -5);
      ctx.restore();
      // 下方钩爪节肢
      ctx.save();
      ctx.rotate(-pulse * 0.08);
      poly(ctx, '#0d4f20', 20, 8, 39, 14, 34, 30, 29, 17, 19, 15);
      poly(ctx, '#58ff83', 22, 10, 36, 15, 33, 25, 29, 16, 20, 14);
      ctx.restore();
      // 头顶发光触角
      ctx.strokeStyle = '#9effb5';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(9, -24);
      ctx.quadraticCurveTo(16, -37, 23 + pulse * 2, -40);
      ctx.stroke();
      circle(ctx, 23 + pulse * 2, -40, 3.8, '#d4ff47');
      ctx.restore();
    }

    // 底部垂落寄生吸盘尾须
    poly(ctx, '#12662b', -12, 23, -15, 36 + pulse * 2, -6, 27, 0, 40 - pulse * 2, 6, 27, 15, 36 + pulse * 2, 12, 23);

    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });

    // 顶部三只发光异形复眼（避开中间 HP 数字）
    circle(ctx, -11, -16, 4, '#082410');
    circle(ctx, 11, -16, 4, '#082410');
    circle(ctx, 0, -20, 3.2, '#082410');
    circle(ctx, -11, -16, 2, '#e6ff54');
    circle(ctx, 11, -16, 2, '#e6ff54');
    circle(ctx, 0, -20, 1.6, '#e6ff54');

    drawOrbHp(ctx, frame);
  },
  drawEntity(ctx, { ball, snapshot, time = 0 }) {
    const rs = ball.roleState;
    for (const [idStr, host] of Object.entries(rs.hosts ?? {})) {
      const target = snapshot.balls.find((b) => b.id === Number(idStr));
      if (!target?.alive) continue;
      const ratio = Math.min(1, (host.growth ?? 0) / MATURE_GROWTH);
      const hot = ratio >= 0.75;
      ctx.save();
      ctx.translate(target.x, target.y);
      ctx.strokeStyle = hot ? '#d4ff39' : '#39ff6a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 36, -Math.PI / 2, -Math.PI / 2 + ratio * Math.PI * 2);
      ctx.stroke();
      const orbit = time * (2.5 + ratio * 5);
      circle(ctx, Math.cos(orbit) * 36, Math.sin(orbit) * 36, 5 + ratio * 3, hot ? '#f0ff6b' : '#39ff6a');
      ctx.restore();
    }
    for (const larva of rs.larvae ?? []) {
      drawLarva(ctx, larva, time);
    }
    for (const burst of rs.bursts ?? []) {
      const p = Math.min(1, (snapshot.tick - burst.tick) / 42);
      ctx.save();
      ctx.globalAlpha *= 1 - p;
      ring(ctx, burst.x, burst.y, 26 + 52 * p, '#7aff99', 5 * (1 - p));
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + p;
        const d = 18 + 44 * p;
        circle(ctx, burst.x + Math.cos(a) * d, burst.y + Math.sin(a) * d, 4 * (1 - p), '#39ff6a');
      }
      ctx.restore();
    }
  },
});

export default plugin;
