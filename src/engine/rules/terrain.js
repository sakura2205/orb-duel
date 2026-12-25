// 地形规则：障碍反弹、地面加减速、传送带位移与熔岩灼伤。
// 地形列表由 config/maps.js 换算得到，存放在 state.terrain，对局中不变。
import { BALL_RADIUS, BASE_SPEED, DT } from '../../config/constants.js';

const SOLID_KINDS = new Set(['pillar', 'wall', 'bumper']);
const GROUND_PACE = { ice: 1.3, swamp: 0.6 };
const BELT_SPEED = 110;
const BUMPER_SPEED = BASE_SPEED * 1.5;
const BUMPER_SPREAD = 0.7;
/** 被魅惑等效果顶在障碍上时，两次撞墙结算的最小间隔。 */
const BOUNCE_LOCK_TICKS = 18;
const LAVA_PERIOD_TICKS = 60;
const LAVA_DAMAGE = 3;

/** 点到地形边缘的带符号距离（内部为负）与朝外的单位法线。 */
function surface(item, x, y) {
  const dx = x - item.x;
  const dy = y - item.y;
  if (item.r) {
    const d = Math.hypot(dx, dy);
    return { gap: d - item.r, normalX: d ? dx / d : 1, normalY: d ? dy / d : 0 };
  }
  const overX = Math.abs(dx) - item.halfX;
  const overY = Math.abs(dy) - item.halfY;
  const signX = Math.sign(dx) || 1;
  const signY = Math.sign(dy) || 1;
  if (overX > 0 && overY > 0) {
    const gap = Math.hypot(overX, overY);
    return { gap, normalX: (signX * overX) / gap, normalY: (signY * overY) / gap };
  }
  return overX > overY
    ? { gap: overX, normalX: signX, normalY: 0 }
    : { gap: overY, normalX: 0, normalY: signY };
}

function standsOn(item, ball) {
  return surface(item, ball.x, ball.y).gap < 0;
}

/** 该点是否避开了全部障碍与熔岩，且至少留出 margin 的距离。 */
export function isClear(terrain, x, y, margin) {
  return terrain.every((item) =>
    (!SOLID_KINDS.has(item.kind) && item.kind !== 'lava') || surface(item, x, y).gap >= margin);
}

/** 把与障碍重叠的点推到障碍外（出生点兜底布局使用）。 */
export function pushOutOfSolids(terrain, point) {
  for (const item of terrain) {
    if (!SOLID_KINDS.has(item.kind)) continue;
    const { gap, normalX, normalY } = surface(item, point.x, point.y);
    if (gap >= BALL_RADIUS) continue;
    point.x += normalX * (BALL_RADIUS - gap);
    point.y += normalY * (BALL_RADIUS - gap);
  }
  return point;
}

/** 冰面与泥潭的速度倍率。 */
export function groundPace(terrain, ball) {
  let pace = 1;
  for (const item of terrain) {
    if (GROUND_PACE[item.kind] && standsOn(item, ball)) pace *= GROUND_PACE[item.kind];
  }
  return pace;
}

/** 传送带把站在上面的球往输送方向带。 */
export function rideBelts(terrain, ball) {
  for (const item of terrain) {
    if (item.kind !== 'belt' || !standsOn(item, ball)) continue;
    ball.x += item.dirX * BELT_SPEED * DT;
    ball.y += item.dirY * BELT_SPEED * DT;
  }
}

/** 弹簧柱：朝法线附近的随机方向加速弹出。 */
function kick(ctx, ball, { normalX, normalY }) {
  const angle = Math.atan2(normalY, normalX) + (ctx.rng.next() - 0.5) * 2 * BUMPER_SPREAD;
  const speed = Math.max(BUMPER_SPEED, Math.hypot(ball.vx, ball.vy));
  ball.vx = Math.cos(angle) * speed;
  ball.vy = Math.sin(angle) * speed;
}

/** 障碍碰撞：推出重叠并反弹。算作一次撞墙时返回墙法线，否则返回 null。 */
export function bounceOffSolids(ctx, ball) {
  let hit = null;
  for (const item of ctx.state.terrain) {
    if (!SOLID_KINDS.has(item.kind)) continue;
    const contact = surface(item, ball.x, ball.y);
    if (contact.gap >= BALL_RADIUS) continue;
    ball.x += contact.normalX * (BALL_RADIUS - contact.gap);
    ball.y += contact.normalY * (BALL_RADIUS - contact.gap);
    const inward = ball.vx * contact.normalX + ball.vy * contact.normalY;
    if (inward >= 0) continue;
    if (item.kind === 'bumper') {
      kick(ctx, ball, contact);
    } else {
      ball.vx -= 2 * inward * contact.normalX;
      ball.vy -= 2 * inward * contact.normalY;
    }
    hit = contact;
  }
  if (!hit || ball.solidLockUntil > ctx.tick) return null;
  ball.solidLockUntil = ctx.tick + BOUNCE_LOCK_TICKS;
  return { normalX: hit.normalX, normalY: hit.normalY };
}

/** 熔岩：每半秒灼伤一次站在里面的球，虚化与潜水中不受影响。 */
export function burnOnLava(ctx) {
  const { state, tick } = ctx;
  if (tick % LAVA_PERIOD_TICKS !== 0) return;
  for (const item of state.terrain) {
    if (item.kind !== 'lava') continue;
    for (const ball of state.balls) {
      if (!ball.alive || ball.phaseUntil > tick || !standsOn(item, ball)) continue;
      ctx.applyDamage(ball, LAVA_DAMAGE, { kind: 'terrain_lava' });
    }
  }
}
