import { chime, noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly, line } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

function drawBobber(ctx, x, y, t, remainingRatio) {
  const bob = Math.sin(t * 7) * 2.5;
  ctx.save();
  ctx.translate(x, y + bob);
  // 水波纹
  const ripple = (t * 1.6) % 1;
  ctx.globalAlpha = 0.65 * (1 - ripple);
  ring(ctx, 0, 0, 14 + ripple * 24, '#7be0ff', 2);
  ctx.globalAlpha = 1;
  // 浮漂主体（上红下白）
  ctx.fillStyle = '#ff4b4b';
  ctx.beginPath();
  ctx.arc(0, 0, 10, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f5fbff';
  ctx.beginPath();
  ctx.arc(0, 0, 10, 0, Math.PI);
  ctx.closePath();
  ctx.fill();
  ring(ctx, 0, 0, 10, '#102836', 2);
  // 浮漂天线与底部小鱼钩
  line(ctx, 0, -10, 0, -19, '#ffd24d', 2.4);
  ctx.strokeStyle = '#d6f0ff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 10);
  ctx.lineTo(0, 18);
  ctx.arc(-3.5, 18, 3.5, 0, Math.PI);
  ctx.stroke();
  // 剩余漂浮时间外弧
  ctx.strokeStyle = '#7be0ffbb';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, 16, -Math.PI / 2, -Math.PI / 2 + remainingRatio * Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawBoot(ctx, boot) {
  ctx.save();
  ctx.translate(boot.x, boot.y);
  ctx.rotate(boot.angle);
  poly(ctx, '#7a4b2a', -7, -14, 5, -14, 5, 2, 15, 5, 15, 12, -10, 12, -10, -2);
  poly(ctx, '#4a2b14', -10, 8, 15, 8, 15, 12, -10, 12);
  ctx.restore();
}

/** 膨胀河豚：引信越短鼓得越圆，尖刺随之张开，外圈标出爆炸范围。 */
function drawPuffer(ctx, puffer, tick) {
  const p = Math.min(1, (tick - puffer.born) / (puffer.burstTick - puffer.born));
  ctx.save();
  ctx.translate(puffer.x, puffer.y);
  circle(ctx, 0, 0, puffer.radius, `rgba(255, 179, 56, ${0.06 + 0.12 * p})`);
  ctx.setLineDash([9, 9]);
  ring(ctx, 0, 0, puffer.radius, '#ffb338', 2.5);
  ctx.setLineDash([]);

  const size = 0.55 + 0.85 * p;
  ctx.rotate(Math.sin(tick * 0.9) * 0.1 * p);
  ctx.scale(size, size);
  // 尖刺、尾鳍与胸鳍
  for (let i = 0; i < 16; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 8);
    poly(ctx, '#fff0b8', 23, -3.5, 27 + 11 * p, 0, 23, 3.5);
    ctx.restore();
  }
  poly(ctx, '#e8862a', -22, 0, -41, -14, -36, 0, -41, 14);
  poly(ctx, '#e8862a', -6, -23, 4, -36, 12, -23);
  // 圆身：上半棕黄带斑点，下半白肚皮
  circle(ctx, 0, 0, 26, '#f2b63a');
  ctx.fillStyle = '#fff8e2';
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0.12, Math.PI - 0.12);
  ctx.quadraticCurveTo(0, -5, 25.8, 3.1);
  ctx.fill();
  for (const [x, y, r] of [[-13, -13, 3.6], [-3, -19, 3], [-18, -4, 2.6], [-6, -9, 2.2]]) {
    circle(ctx, x, y, r, '#a8651c');
  }
  poly(ctx, '#e8862a', -8, 4, -19, 14, -4, 13);
  // 眼睛与嘴
  circle(ctx, 11, -8, 7.5, '#ffffff');
  circle(ctx, 13, -8, 3.8, '#1c2430');
  circle(ctx, 14.3, -9.6, 1.3, '#ffffff');
  circle(ctx, 24, 4, 4.4, '#e0607a');
  circle(ctx, 25, 4, 2, '#7a2036');
  ring(ctx, 0, 0, 26, '#6b3d10', 2);
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'angler',
  palette: ROLE_PALETTE.angler,
  portrait: Object.freeze({ scale: 2.72, offsetX: 160, offsetY: 164 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(380, 520, 0.11, 0.07)]),
    skills: Object.freeze({
      'angler_hook:cast': Object.freeze([noise(600, 2400, 0.22, 0.09), tone(900, 500, 0.1, 0.06, 'sine', 0.2)]),
      'angler_hook:bite': Object.freeze([tone(300, 760, 0.09, 0.12), noise(1800, 900, 0.1, 0.1)]),
      'angler_hook:boot': Object.freeze([
        tone(200, 110, 0.16, 0.08, 'square'),
        tone(150, 90, 0.18, 0.07, 'square', 0.15),
      ]),
      'angler_hook:koi': Object.freeze([...chime([784, 988, 1319, 1568], { step: 0.07, len: 0.2, vol: 0.08 })]),
      'angler_hook:puffer': Object.freeze([tone(260, 640, 0.35, 0.09, 'sawtooth')]),
      'angler_hook:puffer_blast': Object.freeze([noise(1200, 110, 0.35, 0.26), tone(170, 50, 0.3, 0.2, 'triangle')]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    if (t?.hookActive) return '浮漂 ' + ((t.hookTicks ?? 0) / 120).toFixed(1) + ' 秒';
    return '抛竿 ' + Math.ceil((t?.castTicksRemaining ?? 0) / 120) + ' 秒';
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    const sway = Math.sin(t * 4) * 2;

    // 右侧斜伸竹制钓竿与轻垂鱼线
    ctx.save();
    ctx.strokeStyle = '#c89b52';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(14, 10);
    ctx.quadraticCurveTo(34, -14, 44, -36 + sway);
    ctx.stroke();
    line(ctx, 44, -36 + sway, 44, -12 + sway, '#c8f0ffaa', 1.4);
    circle(ctx, 44, -10 + sway, 3.2, '#ff4b4b');
    ctx.restore();

    // 顶部斗笠渔夫帽
    poly(ctx, '#d4a657', -28, -22, 0, -40, 28, -22, 14, -19, -14, -19);
    poly(ctx, '#9c6e2c', -22, -22, 0, -34, 22, -22);

    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball }) {
    const rs = ball.roleState;
    if (!rs.hook) return;
    const hook = rs.hook;
    const mx = (ball.x + hook.x) / 2;
    const my = (ball.y + hook.y) / 2 + 18;
    ctx.save();
    ctx.strokeStyle = '#b8ecffaa';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(ball.x, ball.y);
    ctx.quadraticCurveTo(mx, my, hook.x, hook.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  },
  drawEntity(ctx, { ball, snapshot, time = 0 }) {
    const rs = ball.roleState;
    if (rs.hook) {
      const rem = Math.max(0, Math.min(1, (rs.hook.endTick - snapshot.tick) / (rs.hook.endTick - rs.hook.born)));
      drawBobber(ctx, rs.hook.x, rs.hook.y, time, rem);
    }
    for (const puffer of rs.puffers ?? []) {
      drawPuffer(ctx, puffer, snapshot.tick);
    }
    for (const boot of rs.boots ?? []) {
      drawBoot(ctx, boot);
    }
    for (const c of rs.catches ?? []) {
      const p = Math.min(1, (snapshot.tick - c.tick) / 48);
      ctx.save();
      ctx.globalAlpha *= 1 - p;
      if (c.kind === 'bite') {
        line(ctx, ball.x, ball.y, c.x, c.y, '#e8fbff', 3.5 * (1 - p));
        ring(ctx, c.x, c.y, 18 + 34 * p, '#7be0ff', 4 * (1 - p));
      } else if (c.kind === 'koi') {
        const y = c.y - Math.sin(p * Math.PI) * 32;
        poly(ctx, '#ff8c33', c.x - 14, y, c.x, y - 7, c.x + 14, y, c.x, y + 7);
        poly(ctx, '#ffd85c', c.x - 20, y - 6, c.x - 11, y, c.x - 20, y + 6);
      } else if (c.kind === 'boot') {
        ring(ctx, c.x, c.y, 16 + 26 * p, '#c88c52', 3 * (1 - p));
      }
      ctx.restore();
    }
  },
});

export default plugin;
