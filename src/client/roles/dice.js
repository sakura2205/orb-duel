import { tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly, drawDie } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const WHEEL_COLORS = Object.freeze([
  '#ff5872',
  '#ffc548',
  '#a3ff47',
  '#48edff',
  '#ad81ff',
  '#ff76fd',
]);

export const plugin = Object.freeze({
  roleKey: 'dice',
  palette: ROLE_PALETTE.dice,
  portrait: Object.freeze({ scale: 2.88, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([
      tone(1250, 900, 0.04, 0.05, 'square'),
      tone(980, 700, 0.04, 0.035, 'square', 0.05),
    ]),
    skills: Object.freeze({
      dice_roll: Object.freeze([
        tone(780, 420, 0.06, 0.13, 'triangle'),
        tone(1040, 560, 0.05, 0.11, 'triangle', 0.07),
        tone(860, 460, 0.05, 0.1, 'triangle', 0.13),
        tone(1300, 700, 0.09, 0.1, 'triangle', 0.21),
      ]),
    }),
  }),

  formatTelemetry(telemetry) {
    const t = telemetry ?? {};
    const head = t.face != null ? t.face + ' 点 · 盾 ' + (t.shield ?? 0) : '掷骰';
    return head + ' · ' + Math.ceil((t.rollTicksRemaining ?? 0) / 120) + ' 秒';
  },

  formatDemoBadge(telemetry) {
    return telemetry?.face != null ? telemetry.face + ' 点 · 盾 ' + (telemetry.shield ?? 0) : '掷骰';
  },

  drawBody(ctx, frame) {
    const t = frame.time ?? frame.snapshot?.elapsed ?? 0;
    const face = frame.ball?.telemetry?.face || 5;
    ctx.save();
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    ctx.save();
    ctx.rotate(t);
    for (const col of WHEEL_COLORS) {
      ctx.rotate(Math.PI / 3);
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 30, 0, 1.05);
      ctx.stroke();
    }
    ctx.restore();
    drawDie(ctx, 0, -32, face);
    drawOrbHp(ctx, frame);
    ctx.restore();
  },

  drawUnderlay(ctx, frame) {
    const { ball, snapshot } = frame;
    if (!ball) return;
    const boulders = snapshot?.entities?.boulders ?? [];
    for (const b of boulders) {
      if (b.ownerId !== ball.id) continue;
      if (b.kind != null && b.kind !== 'dice' && b.kind !== 'bomb') continue;
      ring(ctx, b.x, b.y, b.radius ?? 95, '#ff7adb77', 2);
    }
  },

  drawEntity(ctx, frame) {
    if (frame.layer !== 'L4') return;
    const { ball, snapshot } = frame;
    if (!ball) return;

    const boulders = snapshot?.entities?.boulders ?? [];
    for (const b of boulders) {
      if (b.ownerId !== ball.id) continue;
      if (b.kind != null && b.kind !== 'dice' && b.kind !== 'bomb') continue;
      let lift;
      if (b.remainingTicks != null) {
        lift = Math.min(100, Math.max(0, b.remainingTicks) * 1.8);
      } else if (b.endTick != null && snapshot?.tick != null) {
        lift = Math.min(100, Math.max(0, b.endTick - snapshot.tick) * 1.8);
      } else {
        lift = Math.min(100, Math.max(0, 1 - (b.progress ?? 0)) * 100);
      }
      drawDie(ctx, b.x, b.y - lift, b.face ?? 6, 15);
    }

    const missiles = snapshot?.entities?.missiles ?? [];
    const shards = snapshot?.entities?.shards ?? [];
    for (const list of [missiles, shards]) {
      for (const s of list) {
        if (s.ownerId !== ball.id) continue;
        if (s.kind !== 'leech' && s.kind !== 'die' && s.kind !== 'crown' && s.kind !== 'coin') continue;
        const vx = s.vx ?? s.dx ?? 1;
        const vy = s.vy ?? s.dy ?? 0;
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(Math.atan2(vy, vx));
        if (s.kind === 'leech') {
          poly(ctx, '#ff427799', -42, 0, 0, -9, 0, 9);
          ring(ctx, 0, 0, 14, '#ff588b', 3);
          drawDie(ctx, 0, 0, 5, 9);
        } else if (s.kind === 'die') {
          drawDie(ctx, 0, 0, s.face ?? 4, 8);
        } else if (s.kind === 'crown') {
          poly(ctx, '#ffb10099', -46, 0, 0, -10, 0, 10);
          ctx.shadowColor = '#ffc900';
          ctx.shadowBlur = 14;
          circle(ctx, 0, 0, 12, '#ffae00');
          ctx.shadowBlur = 0;
          ring(ctx, 0, 0, 10, '#fff4a4', 2);
          poly(ctx, '#fff9e0', -7, -5, -3, -1, 0, -7, 3, -1, 7, -5, 5, 5, -5, 5);
        } else {
          circle(ctx, 0, 0, 9, '#ffbd18');
          ring(ctx, 0, 0, 6, '#fff7b1', 2);
        }
        ctx.restore();
      }
    }
  },
});

export default plugin;
