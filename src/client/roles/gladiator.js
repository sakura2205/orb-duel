import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly, line } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

export const plugin = Object.freeze({
  roleKey: 'gladiator',
  palette: ROLE_PALETTE.gladiator,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([Object.freeze({ from: 260, to: 140, len: 0.12, vol: 0.09, type: 'triangle' })]),
    cast: Object.freeze({ baseHz: 190, mult: 1.9, waveform: 'noise' }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    if (t?.spinning) return '旋抛中';
    if (t?.stanceTicks > 0) return '抓取姿态 ' + (t.stanceTicks / 120).toFixed(1) + ' 秒';
    return '蓄势 ' + Math.ceil((t?.castTicksRemaining ?? 0) / 120) + ' 秒';
  },
  drawBody(ctx, frame) {
    const ball = frame.ball;
    const t = frame.time ?? 0;
    const stance = (ball?.telemetry?.stanceTicks ?? 0) > 0 || ball?.telemetry?.spinning;

    if (stance) {
      ctx.save();
      ctx.rotate(t * 7);
      ctx.setLineDash([7, 5]);
      ring(ctx, 0, 0, 38, '#ffffffcc', 3);
      ctx.setLineDash([]);
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI / 2);
        poly(ctx, '#ffffff', 33, -4, 43, 0, 33, 4);
      }
      ctx.restore();
    }

    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    // 银白角斗士冠饰与护肩棘刺
    poly(ctx, '#b8c4d4', -10, -24, 0, -37, 10, -24);
    poly(ctx, '#ffffff', -6, -24, 0, -34, 6, -24);
    for (const side of [1, -1]) {
      poly(ctx, '#8b99ad', side * 24, -10, side * 36, -4, side * 33, 9, side * 24, 12);
      poly(ctx, '#f5f8fc', side * 26, -6, side * 34, -2, side * 31, 6, side * 25, 8);
    }
    drawOrbHp(ctx, frame);
  },
  drawEntity(ctx, { ball, snapshot, time = 0 }) {
    const rs = ball.roleState;
    if (rs.grab) {
      const victim = snapshot.balls.find((b) => b.id === rs.grab.targetId);
      if (victim?.alive) {
        ctx.save();
        // 旋转铁链与高速涡流弧
        ctx.setLineDash([6, 4]);
        line(ctx, ball.x, ball.y, victim.x, victim.y, '#e8f0fa', 4);
        ctx.setLineDash([]);
        ctx.strokeStyle = '#ffffff88';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(ball.x, ball.y, 60, rs.grab.angle - 1.4 * rs.grab.spinDir, rs.grab.angle, rs.grab.spinDir < 0);
        ctx.stroke();
        ring(ctx, victim.x, victim.y, 33, '#dfe6f0', 2.5);
        ctx.restore();
      }
    }
    if (rs.thrown) {
      const victim = snapshot.balls.find((b) => b.id === rs.thrown.targetId);
      if (victim?.alive) {
        const ang = Math.atan2(victim.vy || 0, victim.vx || 1);
        ctx.save();
        ctx.translate(victim.x, victim.y);
        ctx.rotate(ang);
        for (let k = -1; k <= 1; k++) {
          line(ctx, -20, k * 11, -58 - 8 * Math.sin(time * 24 + k), k * 11, '#ffffffcc', 2.5);
        }
        ctx.restore();
      }
    }
    if (rs.impact) {
      const p = Math.min(1, (snapshot.tick - rs.impact.tick) / 36);
      ctx.save();
      ctx.globalAlpha *= 1 - p;
      const col = rs.impact.kind === 'crash' ? '#ffe082' : '#ffffff';
      ring(ctx, rs.impact.x, rs.impact.y, 24 + 54 * p, col, 5 * (1 - p));
      circle(ctx, rs.impact.x, rs.impact.y, 12 * (1 - p), '#ffffff');
      ctx.restore();
    }
  },
});

export default plugin;
