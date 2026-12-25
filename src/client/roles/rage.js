import { noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

export const plugin = Object.freeze({
  roleKey: 'rage',
  palette: ROLE_PALETTE.rage,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(140, 85, 0.13, 0.07, 'sawtooth')]),
    skills: Object.freeze({
      rage_charge: Object.freeze([
        tone(110, 253, 0.3, 0.12, 'sawtooth'),
        tone(116, 266, 0.3, 0.09, 'sawtooth'),
      ]),
      rage_slash: Object.freeze([noise(2200, 145, 0.17, 0.16), tone(260, 110, 0.16, 0.12, 'sawtooth')]),
      rage_undying: Object.freeze([
        tone(70, 140, 0.7, 0.16, 'sawtooth'),
        tone(210, 420, 0.7, 0.07, 'square'),
        noise(400, 1800, 0.4, 0.12),
      ]),
    }),
  }),

  formatTelemetry(telemetry) {
    const t = telemetry ?? {};
    if ((t.undyingTicksRemaining ?? 0) > 0) {
      return '不屈 ' + (t.undyingTicksRemaining / 120).toFixed(1) + ' 秒';
    }
    return (t.bloodthirsting ? '嗜血' : '猛冲') + ' · ' + Math.ceil((t.dashTicksRemaining ?? 0) / 120) + ' 秒';
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    ctx.save();
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    for (const i of [-1, 1]) {
      ctx.save();
      ctx.scale(i, 1);
      poly(ctx, '#ffcf93', 11, -19, 22, -33, 29, -46, 31, -24, 23, -11);
      poly(ctx, '#e03735', 10, 17, 29, 28, 25, 15, 39, 8, 24, 6);
      ctx.restore();
    }
    drawOrbHp(ctx, frame);
    ctx.restore();
  },

  drawForeground(ctx, frame) {
    const { ball, snapshot, vfx } = frame;
    if (!ball) return;

    if (ball.alive && (ball.status?.surfTicks ?? 0) > 0) {
      const vx = ball.vx ?? 0;
      const vy = ball.vy ?? 0;
      if (vx !== 0 || vy !== 0) {
        ctx.save();
        ctx.translate(ball.x, ball.y);
        ctx.rotate(Math.atan2(vy, vx));
        poly(ctx, '#ff274880', 0, -19, -110, 0, 0, 19);
        ctx.restore();
      }
    }

    const slashes = vfx?.slashes ?? [];
    for (const s of slashes) {
      if (s.ownerId !== undefined && s.ownerId !== ball.id && s.ballId !== ball.id) continue;
      if (s.ballId !== undefined && s.ballId !== ball.id && s.ownerId !== ball.id) continue;
      const age = s.t != null ? s.t * 120 :
        s.ageTicks != null
          ? s.ageTicks
          : s.startTick != null && snapshot?.tick != null
            ? snapshot.tick - s.startTick
            : s.start != null && snapshot?.tick != null
              ? snapshot.tick - s.start
              : (s.age ?? 0) * 120;

      const drain = Boolean(s.drain || (s.heal ?? 0) > 0);
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate((s.angle ?? 0) - 0.74);
      ctx.lineCap = 'round';
      for (let i = -1; i <= 1; i++) {
        const u = Math.max(0, (age - 3 * (i + 1)) / 30);
        if (u <= 0 || u >= 1) continue;
        const end = -54 + 113 * Math.min(1, u * 2.7);
        const start = -54 + 106 * Math.max(0, (u - 0.38) / 0.62);
        ctx.globalAlpha = Math.min(1, 2 * (1 - u));
        const y = i * 16;
        ctx.beginPath();
        ctx.moveTo(start, y);
        ctx.quadraticCurveTo((start + end) / 2, y + 14, end, y - 9);
        ctx.strokeStyle = drain ? '#ff004c' : '#f54929';
        ctx.lineWidth = 10;
        ctx.stroke();
        ctx.strokeStyle = '#fff4c4';
        ctx.lineWidth = 3;
        ctx.stroke();
        circle(ctx, end, y - 9, 4, '#fff');
      }
      ctx.restore();

      if (!(s.heal > 0) || !ball.alive) continue;
      const angle = s.angle ?? 0;
      for (let i = 0; i < 5; i++) {
        const u = (age - i * 3 - 4) / 42;
        if (u <= 0 || u >= 1) continue;
        const d = Math.sin(Math.PI * u) * (i - 2) * 16;
        const x = s.x + (ball.x - s.x) * u - d * Math.sin(angle);
        const y = s.y + (ball.y - s.y) * u + d * Math.cos(angle);
        circle(ctx, x, y, 6, '#ff174e');
        circle(ctx, x - 1, y - 1, 2.5, '#ffead5');
      }
    }
  },

  drawOverlay(ctx, frame) {
    const { ball, snapshot } = frame;
    if (!ball?.alive) return;
    const t = frame.time ?? snapshot?.elapsed ?? 0;

    if (ball.telemetry?.bloodthirsting) {
      ring(ctx, ball.x, ball.y, 33 + 2 * Math.sin(t * 13), '#ff3764bb', 2);
    }
    if ((ball.telemetry?.undyingTicksRemaining ?? 0) > 0) {
      ring(ctx, ball.x, ball.y, 40 + 4 * Math.sin(6 * t), '#ff8748', 4);
    }
  },
});

export default plugin;
