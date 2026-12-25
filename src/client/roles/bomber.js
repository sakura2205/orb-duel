import { chime, noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly, line, label } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const FUSE_TICKS = 780;

function drawSpark(ctx, x, y, t, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(t * 14);
  ctx.scale(scale, scale);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    poly(ctx, '#ffdb39', -2, -2, 0, -10, 2, -2);
  }
  circle(ctx, 0, 0, 3.5, '#ffffff');
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'bomber',
  palette: ROLE_PALETTE.bomber,
  portrait: Object.freeze({ scale: 2.72, offsetX: 160, offsetY: 166 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(220, 110, 0.12, 0.09, 'triangle')]),
    skills: Object.freeze({
      'bomber_bomb:arm': Object.freeze([
        ...chime([1400, 1400, 1400], { step: 0.12, len: 0.04, vol: 0.06, type: 'square' }),
        noise(4200, 3000, 0.3, 0.05),
      ]),
      'bomber_bomb:pass': Object.freeze([tone(620, 930, 0.08, 0.06, 'square'), noise(5000, 3500, 0.15, 0.05)]),
      'bomber_bomb:detonate': Object.freeze([
        noise(1400, 70, 0.4, 0.3),
        tone(120, 30, 0.5, 0.28),
        noise(3200, 400, 0.2, 0.16),
      ]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    if (t?.bombTicks > 0) return '炸弹 ' + (t.bombTicks / 120).toFixed(1) + ' 秒';
    return '装弹 ' + Math.ceil((t?.castTicksRemaining ?? 0) / 120) + ' 秒';
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;

    // 黑曜炸弹引信顶座与燃烧火花
    ctx.fillStyle = '#1a1b22';
    ctx.fillRect(-11, -34, 22, 10);
    ctx.strokeStyle = '#ff6b78';
    ctx.lineWidth = 2;
    ctx.strokeRect(-11, -34, 22, 10);
    ctx.strokeStyle = '#d9b589';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -34);
    ctx.quadraticCurveTo(10, -45, 20, -40);
    ctx.stroke();
    drawSpark(ctx, 20, -40, t, 0.9);

    // 两侧黑红炸药筒装饰
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#18181f';
      ctx.fillRect(side * 25 - 5, -12, 10, 24);
      ctx.fillStyle = '#ff384d';
      ctx.fillRect(side * 25 - 5, -4, 10, 8);
    }

    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    // 黑曜警示环纹
    ring(ctx, 0, 0, 26, '#18181f', 3);
    drawOrbHp(ctx, frame);
  },
  drawEntity(ctx, { ball, snapshot, time = 0 }) {
    const rs = ball.roleState;
    if (rs.bomb) {
      const carrier = snapshot.balls.find((b) => b.id === rs.bomb.carrierId);
      if (carrier?.alive) {
        const rem = Math.max(0, rs.bomb.explodeAt - snapshot.tick);
        const ratio = Math.min(1, rem / FUSE_TICKS);
        const urgent = rem <= 144;
        const pulse = urgent ? 0.55 + 0.45 * Math.sin(time * 36) : 0.85;
        ctx.save();
        ctx.translate(carrier.x, carrier.y);
        // 危险倒计时外环
        ctx.globalAlpha = pulse;
        ctx.strokeStyle = urgent ? '#ffdb39' : '#ff384d';
        ctx.lineWidth = urgent ? 5 : 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, 39, -Math.PI / 2, -Math.PI / 2 + ratio * Math.PI * 2);
        ctx.stroke();
        // 附着定时炸弹与倒计时读数
        circle(ctx, 24, -24, 11, '#14151a');
        ring(ctx, 24, -24, 11, urgent ? '#ffdb39' : '#ff384d', 2);
        drawSpark(ctx, 32, -33, time, 0.65);
        label(ctx, (rem / 120).toFixed(1), 24, -23, urgent ? '#ffdb39' : '#ffffff', 11, {
          strokeColor: '#000000',
          strokeWidth: 2,
        });
        if ((rs.bomb.passes ?? 0) > 0) {
          label(ctx, `+${rs.bomb.passes * 5}`, 24, -40, '#ffdb39', 12, {
            strokeColor: '#000000',
            strokeWidth: 2,
          });
        }
        ctx.restore();
      }
    }
    for (const bl of rs.blasts ?? []) {
      const p = Math.min(1, (snapshot.tick - bl.tick) / 42);
      ctx.save();
      ctx.globalAlpha *= 1 - p;
      circle(ctx, bl.x, bl.y, bl.r * (0.3 + 0.7 * p), '#ff384d44');
      ring(ctx, bl.x, bl.y, bl.r * p, '#ffdb39', 7 * (1 - p));
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + p;
        line(
          ctx,
          bl.x + Math.cos(a) * bl.r * 0.35 * p,
          bl.y + Math.sin(a) * bl.r * 0.35 * p,
          bl.x + Math.cos(a) * bl.r * p,
          bl.y + Math.sin(a) * bl.r * p,
          '#ff8b3d',
          3,
        );
      }
      ctx.restore();
    }
  },
});

export default plugin;
