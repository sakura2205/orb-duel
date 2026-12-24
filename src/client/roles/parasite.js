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
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([Object.freeze({ from: 310, to: 210, len: 0.11, vol: 0.075, type: 'sine' })]),
    cast: Object.freeze({ baseHz: 290, mult: 2.1, waveform: 'triangle' }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '宿主 ' + (t?.hosts ?? 0) + ' · 成熟 ' + (t?.maxGrowthPct ?? 0) + '%';
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    // 荧光绿生物触须与脉冲菌斑
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + Math.sin(t * 4 + i) * 0.12;
      const r = 30 + 3 * Math.sin(t * 7 + i);
      circle(ctx, Math.cos(a) * r, Math.sin(a) * r, 4, '#9dffb4');
    }
    for (const side of [1, -1]) {
      poly(ctx, '#0c3b19', side * 14, -22, side * 24, -32, side * 18, -16);
    }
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
