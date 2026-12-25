import { noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly, line } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

export const plugin = Object.freeze({
  roleKey: 'gladiator',
  palette: ROLE_PALETTE.gladiator,
  portrait: Object.freeze({ scale: 2.72, offsetX: 160, offsetY: 168 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(260, 140, 0.12, 0.08, 'triangle'), tone(1240, 1180, 0.12, 0.03)]),
    skills: Object.freeze({
      'gladiator_throw:stance': Object.freeze([
        tone(196, 196, 0.28, 0.08, 'sawtooth'),
        tone(294, 294, 0.3, 0.07, 'sawtooth', 0.14),
      ]),
      'gladiator_throw:grab': Object.freeze([noise(1200, 400, 0.08, 0.14), tone(320, 200, 0.1, 0.08, 'square')]),
      'gladiator_throw:throw': Object.freeze([noise(500, 2600, 0.25, 0.17)]),
      'gladiator_throw:slam': Object.freeze([tone(130, 36, 0.32, 0.26), noise(1500, 120, 0.28, 0.22)]),
      'gladiator_throw:crash': Object.freeze([
        tone(150, 50, 0.25, 0.2, 'triangle'),
        noise(2200, 300, 0.2, 0.18),
        tone(940, 880, 0.3, 0.08, 'triangle'),
      ]),
    }),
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
    const sway = Math.sin(t * 6);
    const stance = (ball?.telemetry?.stanceTicks ?? 0) > 0 || ball?.telemetry?.spinning;

    // 抓取姿态时外圈旋转铁链棘轮
    if (stance) {
      ctx.save();
      ctx.rotate(t * 7);
      ctx.setLineDash([7, 5]);
      ring(ctx, 0, 0, 41, '#ffffffcc', 3);
      ctx.setLineDash([]);
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI / 2);
        poly(ctx, '#ffffff', 36, -4, 46, 0, 36, 4);
      }
      ctx.restore();
    }

    // 罗马角斗士猩红马鬃羽冠（高辨识度头盔剪影）
    poly(ctx, '#c92338', -20, -25, -14, -42, -3, -46, 11, -43, 21, -28, 13, -21, -14, -21);
    poly(ctx, '#ff475c', -13, -27, -8, -39, 1, -42, 12, -39, 16, -29, 8, -25, -8, -25);
    // 银钢盔座
    poly(ctx, '#8896aa', -21, -20, -16, -28, 16, -28, 21, -20);
    poly(ctx, '#f5f8fc', -16, -21, -12, -26, 12, -26, 16, -21);

    // 两侧重型带刺护肩与垂挂铁链锁环
    for (const side of [1, -1]) {
      // 护肩钢甲 + 外刺
      poly(ctx, '#6e7d91', side * 22, -14, side * 38, -8, side * 36, 8, side * 22, 13);
      poly(ctx, '#eef4fb', side * 24, -10, side * 34, -5, side * 32, 5, side * 24, 9);
      poly(ctx, '#ffffff', side * 35, -9, side * 44, -14, side * 37, -1);
      // 垂挂角斗士抓钩铁链
      const cx = side * 33;
      const cy = 17 + sway * 2 * side;
      ring(ctx, cx, cy, 5, '#b8c6d8', 2.4);
      ring(ctx, cx + side * 2, cy + 9, 5, '#e8f0fa', 2.4);
    }

    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });

    // 面甲护鼻T型铆钉纹饰（留出中央 HP 数字清晰可读）
    poly(ctx, '#7e8da1', -18, -21, 18, -21, 14, -16, -14, -16);
    poly(ctx, '#99a8bc', -14, 19, 14, 19, 10, 25, -10, 25);
    for (const x of [-10, 0, 10]) {
      circle(ctx, x, -18.5, 1.8, '#ffffff');
    }

    drawOrbHp(ctx, frame);
  },
  drawEntity(ctx, { ball, snapshot, time = 0 }) {
    const rs = ball.roleState;
    if (rs.grab) {
      const victim = snapshot.balls.find((b) => b.id === rs.grab.targetId);
      if (victim?.alive) {
        ctx.save();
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
