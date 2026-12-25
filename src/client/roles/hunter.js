import { noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

function fin(ctx, x, y) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(-21, 0);
  ctx.quadraticCurveTo(-16, -19, 11, -31);
  ctx.quadraticCurveTo(4, -12, 19, 0);
  ctx.fillStyle = '#0b386e';
  ctx.fill();
  ctx.strokeStyle = '#6ce3ff';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function jaws(ctx, bite, tick) {
  const u = (tick - bite.tick) / 60;
  if (u < 0 || u >= 1) return;
  ctx.save();
  ctx.translate(bite.x, bite.y);
  ctx.globalAlpha *= Math.min(1, (1 - u) * 2);
  ring(ctx, 0, 0, 30 + 52 * u, '#71ecff', 4 * (1 - u));
  ctx.rotate(-0.28);
  for (const side of [1, -1]) {
    ctx.save();
    ctx.scale(1, side);
    ctx.translate(0, -12 - 33 * Math.max(0, 1 - u * 2.8));
    poly(ctx, '#157ab4', -48, 6, -34, -15, -9, -22, 18, -20, 38, -11, 48, 6, 0, -3);
    poly(ctx, '#ec4660', -45, 5, 0, -10, 45, 5, 0, 0);
    for (let i = -3; i <= 3; i++) {
      const x = i * 12;
      const y = Math.abs(i) * 2 - 5;
      poly(ctx, '#efffff', x - 6, y, x + 6, y, x, y + (i % 2 ? 20 : 14));
    }
    ctx.restore();
  }
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'hunter',
  palette: ROLE_PALETTE.hunter,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  topPassWhen: (ball) => ball.telemetry?.diveTicks > 0,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(231, 154, 0.11, 0.07), tone(620, 900, 0.05, 0.03, 'sine', 0.06)]),
    skills: Object.freeze({
      'hunter_hunt:dive': Object.freeze([
        noise(1800, 250, 0.4, 0.14),
        tone(300, 700, 0.06, 0.07, 'sine', 0.12),
        tone(360, 820, 0.06, 0.06, 'sine', 0.21),
      ]),
      'hunter_hunt:bite': Object.freeze([
        noise(3400, 900, 0.07, 0.2),
        tone(220, 70, 0.2, 0.2, 'triangle'),
        noise(2600, 700, 0.07, 0.16, 0.08),
      ]),
      'hunter_hunt:execute': Object.freeze([
        noise(3400, 900, 0.07, 0.22),
        tone(110, 38, 0.45, 0.2, 'sawtooth'),
        noise(1600, 200, 0.3, 0.2, 0.07),
      ]),
      'hunter_hunt:miss': Object.freeze([noise(900, 300, 0.25, 0.17)]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return t?.diveTicks > 0 ? '潜水无敌 ' + (t.diveTicks / 120).toFixed(1) + ' 秒'
      : '下潜 ' + Math.ceil((t?.castTicksRemaining ?? 0) / 120) + ' 秒';
  },
  drawBody(ctx, frame) {
    const ball = frame.ball;
    const time = frame.time ?? 0;
    if (ball?.telemetry?.diveTicks > 0) {
      ctx.save();
      ctx.scale(1, 0.42);
      circle(ctx, 0, 0, 35, '#00538c77');
      for (let i = 0; i < 3; i++) {
        const p = (time * 1.7 + i / 3) % 1;
        ctx.globalAlpha = 1 - p;
        ring(ctx, 0, 0, 18 + 30 * p, '#69dbff', 2);
      }
      ctx.restore();
      fin(ctx, 0, 1);
      return;
    }
    fin(ctx, 0, -17);
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    for (const side of [1, -1]) {
      poly(ctx, '#75e2ff', side * 21, 11, side * 39, 22, side * 27, -4);
      poly(ctx, '#ff475b', side * 8, -13, side * 21, -19, side * 15, -12);
    }
    for (let i = -2; i <= 2; i++) {
      const y = 19 - Math.abs(i) * 2;
      poly(ctx, '#edfaff', i * 7 - 3, y, i * 7 + 3, y, i * 7, y + 7);
    }
    drawOrbHp(ctx, frame);
  },
  drawEntity(ctx, { ball, snapshot }) {
    const rs = ball.roleState;
    const target = snapshot.balls.find((b) => b.id === (rs.targetId ?? rs.bleed?.targetId));
    if (target?.alive && rs.targetId != null) {
      ring(ctx, target.x, target.y, 36 + 3 * Math.cos(snapshot.elapsed * 11), '#ff4d65', 2);
    } else if (target?.alive && rs.bleed) {
      const y = target.y + 24 + (snapshot.elapsed * 30) % 20;
      poly(ctx, '#ff2548', target.x, y - 8, target.x - 4, y, target.x + 4, y);
      circle(ctx, target.x, y, 4, '#ff2548');
    }
    if (rs.bite) jaws(ctx, rs.bite, snapshot.tick);
  },
});

export default plugin;
