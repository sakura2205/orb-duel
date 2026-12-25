import { chime, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly, label } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const RULE_LABELS = Object.freeze({
  no_wall: '禁撞墙',
  no_cast: '禁技能',
  no_touch: '禁碰人',
});

function drawCard(ctx, x, y, color, tilt = 0, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.scale(scale, scale);
  ctx.fillStyle = color;
  ctx.fillRect(-7, -10, 14, 20);
  ctx.strokeStyle = '#ffffffcc';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-7, -10, 14, 20);
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'referee',
  palette: ROLE_PALETTE.referee,
  portrait: Object.freeze({ scale: 2.72, offsetX: 160, offsetY: 164 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(680, 920, 0.1, 0.07)]),
    skills: Object.freeze({
      'referee_whistle:decree': Object.freeze([
        ...chime([2100, 2350, 2100, 2350], { step: 0.05, len: 0.08, vol: 0.05, type: 'square' }),
      ]),
      'referee_whistle:yellow': Object.freeze([tone(2200, 2150, 0.14, 0.05, 'square')]),
      'referee_whistle:red': Object.freeze([
        ...chime([2100, 2350, 2100, 2350], { step: 0.05, len: 0.08, vol: 0.05, type: 'square' }),
        tone(150, 60, 0.3, 0.16, 'triangle'),
      ]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    const ruleText = t?.rule ? (RULE_LABELS[t.rule] ?? t.rule) : '下次吹哨';
    const ticks = t?.rule ? t.ruleTicksRemaining : t?.castTicksRemaining;
    const sec = Math.ceil((ticks ?? 0) / 120);
    return `${ruleText} · ${sec} 秒`;
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    const bob = Math.sin(t * 5) * 2.5;

    // 左侧悬浮黄牌、右侧悬浮红牌
    drawCard(ctx, -37, -4 + bob, '#ffe033', -0.18, 0.92);
    drawCard(ctx, 37, -4 - bob, '#ff3344', 0.18, 0.92);

    // 头顶鎏金裁判哨
    ctx.save();
    ctx.translate(0, -35 + bob * 0.5);
    poly(ctx, '#ffd84d', -12, -4, 4, -7, 13, -3, 13, 4, 2, 7, -12, 4);
    circle(ctx, 5, 0, 5.5, '#f0b829');
    circle(ctx, 5, 0, 2.3, '#1a1a1f');
    ctx.restore();

    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });

    // 经典黑白竖条纹裁判服装饰（避开中间 HP 数字）
    ctx.save();
    ctx.fillStyle = '#14151acc';
    ctx.fillRect(-19, -15, 5, 30);
    ctx.fillRect(14, -15, 5, 30);
    ctx.restore();

    drawOrbHp(ctx, frame);
  },
  drawOverlay(ctx, { ball, snapshot, time = 0 }) {
    const rs = ball.roleState;
    if (rs.rule && ball.alive) {
      const ruleText = RULE_LABELS[rs.rule] ?? rs.rule;
      const bx = Math.max(54, Math.min((snapshot.width || 1000) - 54, ball.x));
      const by = ball.y < 76 ? ball.y + 52 : ball.y - 52;
      ctx.save();
      ctx.fillStyle = '#12131acc';
      ctx.fillRect(bx - 38, by - 12, 76, 24);
      ctx.strokeStyle = '#ffd84d';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx - 38, by - 12, 76, 24);
      label(ctx, ruleText, bx, by + 1, '#ffe566', 14);
      ctx.restore();
    }

    // 持有黄牌的敌人旁显示悬浮黄牌图标
    for (const [idStr, card] of Object.entries(rs.cards ?? {})) {
      if ((card?.yellows ?? 0) <= 0) continue;
      const target = snapshot.balls.find((b) => b.id === Number(idStr));
      if (!target?.alive) continue;
      drawCard(ctx, target.x + 30, target.y - 24 + Math.sin(time * 7) * 2, '#ffe033', 0.16, 0.78);
    }

    // 红黄牌判定特效与禁闭红框
    for (const fl of rs.flashes ?? []) {
      const target = snapshot.balls.find((b) => b.id === fl.targetId);
      const x = target?.alive ? target.x : fl.x;
      const y = target?.alive ? target.y : fl.y;
      if (fl.kind === 'red') {
        const pulse = 1 + Math.sin(time * 14) * 0.04;
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(pulse, pulse);
        ctx.strokeStyle = '#ff2a3c';
        ctx.lineWidth = 4;
        ctx.setLineDash([8, 5]);
        ctx.strokeRect(-38, -38, 76, 76);
        ctx.setLineDash([]);
        ctx.fillStyle = '#ff2a3c24';
        ctx.fillRect(-38, -38, 76, 76);
        drawCard(ctx, 0, -48, '#ff2a3c', 0, 0.9);
        ctx.restore();
      } else {
        const p = Math.min(1, (snapshot.tick - fl.tick) / 72);
        ctx.save();
        ctx.globalAlpha *= 1 - p;
        ring(ctx, x, y, 28 + p * 26, '#ffe033', 3.5 * (1 - p));
        drawCard(ctx, x, y - 40 - p * 14, '#ffe033', -0.1, 0.9);
        ctx.restore();
      }
    }
  },
});

export default plugin;
