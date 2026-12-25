import { noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

export const plugin = Object.freeze({
  roleKey: 'builder',
  palette: ROLE_PALETTE.builder,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(217, 155, 0.07, 0.055, 'square'), noise(1400, 500, 0.05, 0.05)]),
    skills: Object.freeze({
      builder_wall_place: Object.freeze([
        noise(2400, 700, 0.06, 0.13),
        tone(310, 190, 0.07, 0.08, 'square'),
        noise(2400, 700, 0.06, 0.12, 0.13),
        tone(310, 190, 0.07, 0.07, 'square', 0.13),
      ]),
      builder_wall_shatter: Object.freeze([noise(1300, 180, 0.35, 0.2), tone(155, 70, 0.25, 0.14, 'triangle')]),
      builder_siege_detonate: Object.freeze([
        noise(700, 90, 0.4, 0.26),
        tone(95, 34, 0.5, 0.24),
        noise(1900, 300, 0.3, 0.14, 0.15),
      ]),
    }),
  }),

  formatTelemetry(telemetry) {
    const t = telemetry ?? {};
    if (t.siegeCollapsing) return '围城收缩';
    return (
      '墙 ' +
      (t.wallCount ?? 0) +
      '/4 · ' +
      Math.ceil((t.buildTicksRemaining ?? 0) / 120) +
      ' 秒'
    );
  },

  formatDemoBadge() {
    return '技能演示';
  },

  drawBody(ctx, frame) {
    ctx.save();
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    ctx.save();
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = '#69b7ff';
      ctx.fillRect(-19, -31, 38, 6);
      for (let j = -1; j <= 1; j++) ctx.fillRect(j * 14 - 5, -38, 10, 8);
    }
    ctx.restore();
    drawOrbHp(ctx, frame);
    ctx.restore();
  },

  drawEntity(ctx, frame) {
    if (frame.layer !== 'L3a') return;
    const { ball, snapshot } = frame;
    if (!ball) return;
    const walls = snapshot?.entities?.walls ?? [];
    for (const w of walls) {
      if (w.ownerId !== ball.id) continue;
      ctx.save();
      ctx.translate(w.x, w.y);
      if (w.axis === 'y') ctx.rotate(Math.PI / 2);
      ctx.fillStyle = '#1c4593';
      ctx.fillRect(-7, -66, 14, 132);
      ctx.strokeStyle = '#7ad8ff';
      ctx.lineWidth = 2;
      ctx.strokeRect(-7, -66, 14, 132);
      const hp = w.hp ?? 3;
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i < hp ? '#9cddff' : '#243653';
        ctx.fillRect(-4, i * 44 - 63, 8, 37);
      }
      ctx.restore();
    }
  },
});

export default plugin;
