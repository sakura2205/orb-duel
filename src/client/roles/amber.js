import { chime, noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly, linePt } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';
import hive from './hive.js';
import magnet from './magnet.js';

function specimen(ctx, item, t) {
  const kind = item.kind;
  if (kind === 'bee') {
    circle(ctx, -4, -5, 5, '#e8fbff');
    circle(ctx, 4, -5, 5, '#e8fbff');
    circle(ctx, 0, 2, 6, '#ffe32a');
    ctx.fillStyle = '#2d1708';
    ctx.fillRect(-2, -4, 4, 12);
  } else if (kind === 'disc') {
    ctx.save();
    ctx.rotate(t * 6);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      poly(ctx, '#c6e0f9', 0, -4, 12, -8, 7, 1, 0, 3);
    }
    circle(ctx, 0, 0, 4, '#6683a8');
    ctx.restore();
  } else if (kind === 'wisp') {
    poly(ctx, '#35dedb', -8, 2, -6, -11, 0, -5, 6, -14, 8, 4);
    circle(ctx, 0, 1, 8, '#36e4dc');
    circle(ctx, 0, 3, 5, '#eaffff');
  } else if (kind === 'leech') {
    circle(ctx, 0, 0, 9, '#ff588b');
    circle(ctx, 0, 0, 4, '#ffe1ef');
  } else if (kind === 'bottle') {
    ctx.fillStyle = '#fff';
    ctx.fillRect(-3, -12, 6, 7);
    circle(ctx, 0, 1, 8, ['#fa3743', '#41acff', '#ffee65'][item.type] ?? '#ffcd39');
  } else if (['cell', 'coin', 'crown', 'die'].includes(kind)) {
    circle(ctx, 0, 0, 8, kind === 'cell' ? '#fff1bf' : '#ffbd24');
    circle(ctx, 0, 0, 4, '#fff');
  } else {
    poly(ctx, kind === 'amber' ? '#ffb11a' : '#86efff', 0, -12, 7, 0, 0, 12, -7, 0);
    poly(ctx, '#fff', 0, -12, 0, 4, -5, 0);
  }
}

function gem(ctx, x, y, scale, item, t) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  poly(ctx, '#ffa51480', 0, -27, 19, -11, 18, 12, 0, 26, -19, 11, -20, -9);
  poly(ctx, '#ffbc37b0', -20, -9, 0, -27, -12, -6, -9, 9, 0, 26, -19, 11);
  poly(ctx, '#ff790fb0', 0, 26, 12, 4, 19, -11, 18, 12);
  poly(ctx, '#fff5ad', -20, -9, 0, -27, -12, -10, -17, 1);
  poly(ctx, '#ffdc63', 0, -27, 19, -11, 12, -8);
  if (item) specimen(ctx, item, t);
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'amber',
  palette: ROLE_PALETTE.amber,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(1020, 680, 0.11, 0.06), tone(2040, 1990, 0.08, 0.025)]),
    skills: Object.freeze({
      'amber_crystal:grow': Object.freeze([...chime([680, 1020, 1360], { step: 0.06, len: 0.18, vol: 0.07 })]),
      'amber_crystal:store': Object.freeze([tone(1360, 1700, 0.15, 0.07)]),
      'amber_crystal:seal': Object.freeze([tone(1700, 560, 0.35, 0.11, 'triangle'), noise(3600, 2200, 0.2, 0.06)]),
      'amber_crystal:break': Object.freeze([noise(4200, 1200, 0.18, 0.16), tone(1900, 1100, 0.12, 0.08, 'triangle')]),
      'amber_crystal:resonate': Object.freeze([
        tone(680, 690, 0.5, 0.1),
        tone(1020, 1010, 0.5, 0.07),
        tone(1700, 1690, 0.4, 0.05, 'sine', 0.06),
      ]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '琥珀 ' + (t?.crystals ?? 0) + '/3 · 藏品 ' + (t?.stored ?? 0);
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3 - Math.PI / 2;
      gem(ctx, Math.cos(a) * 33, Math.sin(a) * 33 + 2 * Math.sin(t * 4 + i), 0.48, null, t);
    }
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, frame) {
    hive.drawUnderlay(ctx, frame);
    const rs = frame.ball.roleState;
    const gems = rs.crystals ?? [];
    if (rs.nextBurst != null && gems.length > 1) {
      gems.forEach((c, i) => linePt(ctx, c, gems[(i + 1) % gems.length], '#ffd25e', 3));
    }
  },
  drawEntity(ctx, frame) {
    const { snapshot, ball, time = 0 } = frame;
    hive.drawEntity(ctx, { ...frame, layer: 'L3a' });
    magnet.drawEntity(ctx, frame);
    for (const c of ball.roleState.crystals ?? []) {
      const target = snapshot.balls.find((b) => b.id === c.victimId);
      if (target) {
        gem(ctx, target.x, target.y, 1.8, null, time);
      } else {
        const y = c.y + Math.sin(time * 4 + c.x) * 3;
        if (c.item) ring(ctx, c.x, y, 27, '#ffcc68', 2);
        gem(ctx, c.x, y, 1, c.item, time);
      }
    }
    for (const burst of ball.roleState.bursts ?? []) {
      const p = (snapshot.tick - burst.tick) / 54;
      ctx.save();
      ctx.globalAlpha *= 1 - p;
      ctx.translate(burst.x, burst.y);
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        const d = 15 + (45 + i % 4 * 9) * p;
        ctx.save();
        ctx.translate(Math.cos(a) * d, Math.sin(a) * d + 23 * p * p);
        ctx.rotate(a + 5 * p);
        poly(ctx, i % 2 ? '#fff4aa' : '#ffb019', -6, -3, 8, 0, 0, 4);
        ctx.restore();
      }
      ctx.restore();
    }
    for (const shot of snapshot.entities.shards ?? []) {
      if (shot.ownerId !== ball.id) continue;
      ctx.save();
      ctx.translate(shot.x, shot.y);
      ring(ctx, 0, 0, 13, '#ffbd4a', 2);
      specimen(ctx, shot, time);
      ctx.restore();
    }
  },
});

export default plugin;
