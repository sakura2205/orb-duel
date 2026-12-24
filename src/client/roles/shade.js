import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly, line } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const BASE_DELAY_INDEX = 24;
const STRETCHED_DELAY_INDEX = 48;

function drawShadowTail(ctx, trail, tipIndex, isSelf, isStretched) {
  if (!Array.isArray(trail) || trail.length < 3) return;
  const end = Math.min(trail.length - 1, tipIndex);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(trail[0][0], trail[0][1]);
  for (let i = 1; i <= end; i += 2) {
    ctx.lineTo(trail[i][0], trail[i][1]);
  }
  ctx.lineTo(trail[end][0], trail[end][1]);
  ctx.strokeStyle = isSelf ? '#2a114f99' : isStretched ? '#c84dffaa' : '#4a1d8888';
  ctx.lineWidth = isStretched ? 11 : 7;
  ctx.lineCap = 'round';
  ctx.stroke();

  // 实体影子残影球
  const tip = trail[end];
  const r = isSelf ? 18 : isStretched ? 21 : 18;
  circle(ctx, tip[0], tip[1], r, isSelf ? '#140826cc' : isStretched ? '#320d52cc' : '#1b0b33bb');
  ring(ctx, tip[0], tip[1], r, isSelf ? '#945eff' : isStretched ? '#ff5ce1' : '#8a4fff', isStretched ? 3 : 2);
  if (isStretched && end > BASE_DELAY_INDEX) {
    const mid = trail[BASE_DELAY_INDEX];
    circle(ctx, mid[0], mid[1], 11, '#320d52aa');
    ring(ctx, mid[0], mid[1], 11, '#ff5ce1bb', 1.8);
  }
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'shade',
  palette: ROLE_PALETTE.shade,
  portrait: Object.freeze({ scale: 2.72, offsetX: 160, offsetY: 164 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([Object.freeze({ from: 260, to: 170, len: 0.12, vol: 0.075, type: 'triangle' })]),
    cast: Object.freeze({ baseHz: 340, mult: 0.62, waveform: 'sawtooth' }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    const backstabs = t?.backstabs ?? 0;
    const stretched = t?.stretchedCount ?? 0;
    return stretched > 0 ? `长影 ${stretched} · 背刺 ${backstabs}` : `暗影背刺 ${backstabs}`;
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    const sway = Math.sin(t * 5) * 2.5;

    // 两侧悬浮暗影短匕与深渊披风尖刺
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * 34, sway * side);
      ctx.rotate(side * 0.35);
      poly(ctx, '#1b0a33', 0, -14, side * 7, 2, 0, 12, -side * 5, 2);
      poly(ctx, '#b46cff', 0, -12, side * 4, 0, 0, 8, -side * 2, 0);
      ctx.restore();
    }

    // 头顶暗影兜帽双角
    poly(ctx, '#18092b', -22, -16, -28, -36 + sway * 0.5, -8, -24, 0, -34, 8, -24, 28, -36 - sway * 0.5, 22, -16);
    poly(ctx, '#9c54ff88', -16, -20, -21, -31 + sway * 0.5, -7, -23);
    poly(ctx, '#9c54ff88', 16, -20, 21, -31 - sway * 0.5, 7, -23);

    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });

    // 顶部暗紫冷冽双瞳（避开中间 HP 数字）
    poly(ctx, '#e099ff', -14, -15, -6, -12, -11, -18);
    poly(ctx, '#e099ff', 14, -15, 6, -12, 11, -18);

    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball, snapshot }) {
    const rs = ball.roleState;
    const trails = rs.trails ?? {};
    const stretched = rs.stretched ?? {};
    const tick = snapshot.tick ?? 0;

    // 先画噬影者自身实体影子
    const selfTrail = trails[String(ball.id)];
    if (selfTrail) {
      drawShadowTail(ctx, selfTrail, BASE_DELAY_INDEX, true, false);
    }

    // 再画所有存活敌人的实体影子
    for (const other of snapshot.balls ?? []) {
      if (!other.alive || other.id === ball.id) continue;
      const eKey = String(other.id);
      const trail = trails[eKey];
      if (!trail) continue;
      const isStretched = (stretched[eKey] ?? -1) > tick;
      drawShadowTail(ctx, trail, isStretched ? STRETCHED_DELAY_INDEX : BASE_DELAY_INDEX, false, isStretched);
    }
  },
  drawEntity(ctx, { ball, snapshot }) {
    const rs = ball.roleState;
    for (const fl of rs.flashes ?? []) {
      const p = Math.min(1, (snapshot.tick - fl.tick) / 36);
      ctx.save();
      ctx.globalAlpha *= 1 - p;
      if (fl.kind === 'backstab') {
        const col = fl.stretched ? '#ff5ce1' : '#b86bff';
        line(ctx, fl.x, fl.y, fl.tx, fl.ty, col, 4 * (1 - p));
        ring(ctx, fl.tx, fl.ty, 22 + 34 * p, col, 4 * (1 - p));
        line(ctx, fl.tx - 24, fl.ty - 24, fl.tx + 24, fl.ty + 24, '#ffffff', 3 * (1 - p));
        line(ctx, fl.tx + 24, fl.ty - 24, fl.tx - 24, fl.ty + 24, col, 3 * (1 - p));
      } else {
        ring(ctx, fl.x, fl.y, 18 + 32 * p, '#a85cff', 3.5 * (1 - p));
      }
      ctx.restore();
    }
  },
});

export default plugin;
