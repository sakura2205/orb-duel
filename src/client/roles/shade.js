import { noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, ring, poly, line } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const BASE_DELAY_INDEX = 24;
const STRETCHED_DELAY_INDEX = 48;
/** 引擎每 4 tick 记录一个轨迹点。 */
const SAMPLE_TICKS = 4;
const STAMP_SPACING = 9;
/** 相邻轨迹点超过此距离视为传送，不连线。 */
const TELEPORT_DISTANCE = 90;
const SHADOW_CORE = '#06020d';

/** 影带由贴身端到末端逐级变暗；edge 用于影魂轮廓与双瞳。 */
const SHADOW_TONES = Object.freeze({
  self: Object.freeze({ fade: ['#5b6cff', '#4a45e0', '#3a2bb0', '#2a1c80'], edge: '#8f9bff' }),
  enemy: Object.freeze({ fade: ['#a35bff', '#7f38e6', '#5d22b4', '#401583'], edge: '#c08bff' }),
  stretched: Object.freeze({ fade: ['#ff5ce1', '#cf3fd8', '#9128bd', '#5f1a92'], edge: '#ff8ceb' }),
});

/** 在两个采样点之间插值，让影子平滑跟随，而不是每 4 tick 跳一格。 */
function smoothTrail(trail, tipIndex, tick) {
  const end = Math.min(trail.length - 1, tipIndex);
  const blend = (tick % SAMPLE_TICKS) / SAMPLE_TICKS;
  const points = [trail[0]];
  for (let i = 1; i <= end; i++) {
    const [x, y] = trail[i];
    const dx = trail[i - 1][0] - x;
    const dy = trail[i - 1][1] - y;
    const step = Math.hypot(dx, dy) > TELEPORT_DISTANCE ? 0 : blend;
    points.push([x + dx * step, y + dy * step]);
  }
  return points;
}

/** 沿轨迹等距取样；p 为 0（贴身）到 1（末端），越靠后左右飘动越大。 */
function shadowStamps(points, time) {
  const stamps = [];
  const last = points.length - 1;
  let travelled = 0;
  let next = 0;
  for (let i = 1; i <= last; i++) {
    const [ax, ay] = points[i - 1];
    const dx = points[i][0] - ax;
    const dy = points[i][1] - ay;
    const length = Math.hypot(dx, dy);
    if (length === 0 || length > TELEPORT_DISTANCE) continue;
    for (; next <= travelled + length; next += STAMP_SPACING) {
      const k = (next - travelled) / length;
      const p = (i - 1 + k) / last;
      const sway = Math.sin(p * 9 - time * 5) * 5 * p * (1 - p) * 2;
      stamps.push({ x: ax + dx * k - (dy / length) * sway, y: ay + dy * k + (dx / length) * sway, p });
    }
    travelled += length;
  }
  return stamps;
}

/** 影子末端：标出真实判定位置的影魂。 */
function drawWraith(ctx, sprites, [x, y], radius, edge, time) {
  sprites.drawGlow(ctx, x, y, radius * 1.9, edge, 0.5);
  sprites.drawGlow(ctx, x, y, radius * 1.35, SHADOW_CORE, 1);
  circle(ctx, x, y, radius * 0.72, SHADOW_CORE);
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = edge;
  ctx.lineCap = 'round';
  // 两道相对旋转的残月弧，替代生硬的整圈描边
  for (const [start, alpha] of [[time * 1.6, 0.85], [time * 1.6 + Math.PI, 0.4]]) {
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, radius, start, start + 1.7);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.9;
  const eye = radius / 18;
  for (const side of [-1, 1]) {
    poly(ctx, edge, side * 9 * eye, -4 * eye, side * 3 * eye, 0, side * 7 * eye, 1.5 * eye);
  }
  ctx.restore();
}

function drawShadowTail(ctx, { sprites, time, snapshot }, trail, tone, isStretched) {
  if (!Array.isArray(trail) || trail.length < 3) return;
  const { fade, edge } = SHADOW_TONES[tone];
  const points = smoothTrail(trail, isStretched ? STRETCHED_DELAY_INDEX : BASE_DELAY_INDEX, snapshot.tick);
  const stamps = shadowStamps(points, time);
  const width = isStretched ? 27 : 23;

  for (const { x, y, p } of stamps) {
    const color = fade[Math.min(fade.length - 1, Math.floor(p * fade.length))];
    sprites.drawGlow(ctx, x, y, width * (1 - 0.35 * p), color, 0.66 - 0.26 * p);
  }
  // 黑色影芯由浅入深，只留下发光的烟边
  for (const { x, y, p } of stamps) {
    sprites.drawGlow(ctx, x, y, width * (0.5 - 0.12 * p), SHADOW_CORE, 0.25 + 0.55 * p);
  }

  if (isStretched && points.length > BASE_DELAY_INDEX + 1) {
    drawWraith(ctx, sprites, points[BASE_DELAY_INDEX], 12, edge, time);
  }
  drawWraith(ctx, sprites, points.at(-1), isStretched ? 21 : 18, edge, time);
}

export const plugin = Object.freeze({
  roleKey: 'shade',
  palette: ROLE_PALETTE.shade,
  portrait: Object.freeze({ scale: 2.72, offsetX: 160, offsetY: 164 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(260, 170, 0.12, 0.075, 'triangle')]),
    skills: Object.freeze({
      'shade_shadow:step': Object.freeze([noise(700, 260, 0.2, 0.09), tone(200, 130, 0.2, 0.08, 'triangle')]),
      'shade_shadow:backstab': Object.freeze([noise(5200, 1500, 0.09, 0.2), tone(420, 90, 0.25, 0.13, 'sawtooth')]),
    }),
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
  drawUnderlay(ctx, frame) {
    const { ball, snapshot } = frame;
    const rs = ball.roleState;
    const trails = rs.trails ?? {};
    const stretched = rs.stretched ?? {};
    const tick = snapshot.tick ?? 0;

    // 先画噬影者自身实体影子
    const selfTrail = trails[String(ball.id)];
    if (selfTrail) {
      drawShadowTail(ctx, frame, selfTrail, 'self', false);
    }

    // 再画所有存活敌人的实体影子
    for (const other of snapshot.balls ?? []) {
      if (!other.alive || other.id === ball.id) continue;
      const eKey = String(other.id);
      const trail = trails[eKey];
      if (!trail) continue;
      const isStretched = (stretched[eKey] ?? -1) > tick;
      drawShadowTail(ctx, frame, trail, isStretched ? 'stretched' : 'enemy', isStretched);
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
