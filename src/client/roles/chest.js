import { chime, noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

function drawChestBox(ctx, x, y, enraged, t) {
  ctx.save();
  ctx.translate(x, y);
  if (enraged) ctx.rotate(Math.sin(t * 28) * 0.16);
  // 宝箱底座（真宝与未激怒拟态怪外观完全一致）
  ctx.fillStyle = '#201916';
  ctx.fillRect(-18, -12, 36, 26);
  ctx.strokeStyle = '#e8b948';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(-18, -12, 36, 26);
  // 金属竖箍
  ctx.fillStyle = '#d4a238';
  ctx.fillRect(-12, -12, 4, 26);
  ctx.fillRect(8, -12, 4, 26);

  if (enraged) {
    // 激怒状态：箱盖掀开露出尖牙与红舌！
    ctx.fillStyle = '#33251e';
    ctx.fillRect(-19, -22, 38, 10);
    ctx.strokeStyle = '#ff6b4a';
    ctx.strokeRect(-19, -22, 38, 10);
    poly(ctx, '#ff2e55', -13, -11, 13, -11, 0, -2);
    for (let i = -2; i <= 2; i++) {
      poly(ctx, '#ffffff', i * 6 - 2, -12, i * 6 + 2, -12, i * 6, -5);
    }
  } else {
    // 闭合箱盖与金色锁扣
    ctx.fillStyle = '#2e241f';
    ctx.fillRect(-19, -17, 38, 9);
    ctx.strokeStyle = '#f5d272';
    ctx.strokeRect(-19, -17, 38, 9);
    ctx.fillStyle = '#ffdf78';
    ctx.fillRect(-4, -10, 8, 9);
    circle(ctx, 0, -6, 2, '#141112');
  }
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'chest',
  palette: ROLE_PALETTE.chest,
  portrait: Object.freeze({ scale: 2.72, offsetX: 160, offsetY: 166 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([
      tone(260, 180, 0.11, 0.06, 'square'),
      tone(1976, 1950, 0.06, 0.02, 'sine', 0.05),
    ]),
    skills: Object.freeze({
      'chest_trigger:spawn': Object.freeze([
        tone(390, 300, 0.07, 0.06, 'square'),
        tone(520, 420, 0.07, 0.05, 'square', 0.08),
      ]),
      'chest_trigger:treasure': Object.freeze([
        ...chime([988, 1319, 1568, 2093], { step: 0.07, len: 0.14, vol: 0.05, type: 'square' }),
      ]),
      'chest_trigger:bite': Object.freeze([noise(3000, 700, 0.06, 0.18), tone(190, 80, 0.16, 0.14, 'sawtooth')]),
      'chest_trigger:enrage': Object.freeze([
        tone(95, 180, 0.4, 0.12, 'sawtooth'),
        tone(101, 190, 0.4, 0.1, 'sawtooth'),
      ]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '宝箱 ' + (t?.chests ?? 0) + '/5' + (t?.enraged > 0 ? ' · 狂暴 ' + t.enraged : '');
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    const chomp = Math.abs(Math.sin(t * 4)) * 3;

    // 顶部黑曜金宝箱盖与微露白牙
    ctx.fillStyle = '#1b1615';
    ctx.fillRect(-23, -38 - chomp, 46, 14);
    ctx.strokeStyle = '#f5cf6b';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(-23, -38 - chomp, 46, 14);
    ctx.fillStyle = '#d4a238';
    ctx.fillRect(-15, -38 - chomp, 5, 14);
    ctx.fillRect(10, -38 - chomp, 5, 14);
    for (let i = -2; i <= 2; i++) {
      poly(ctx, '#ffffff', i * 8 - 3, -24 - chomp, i * 8 + 3, -24 - chomp, i * 8, -18 - chomp * 0.4);
    }

    // 两侧黑金铁环扣
    for (const side of [-1, 1]) {
      ring(ctx, side * 32, 2, 6, '#e8b948', 3);
    }

    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    // 底部金色锁孔徽章
    ctx.fillStyle = '#1b1615';
    ctx.fillRect(-7, 17, 14, 11);
    ctx.strokeStyle = '#ffdf78';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(-7, 17, 14, 11);
    drawOrbHp(ctx, frame);
  },
  drawEntity(ctx, { ball, snapshot, time = 0 }) {
    const rs = ball.roleState;
    for (const c of rs.chests ?? []) {
      drawChestBox(ctx, c.x, c.y, c.enraged, time);
    }
    for (const fl of rs.flashes ?? []) {
      const p = Math.min(1, (snapshot.tick - fl.tick) / 40);
      ctx.save();
      ctx.globalAlpha *= 1 - p;
      const col = fl.kind === 'treasure' ? '#63ed91' : '#ff475c';
      ring(ctx, fl.x, fl.y, 20 + 42 * p, col, 5 * (1 - p));
      ctx.restore();
    }
  },
});

export default plugin;
