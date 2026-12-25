// 地形规则：障碍反弹（含岩浆冷却成的岩壳）、地面加减速、传送带位移与熔岩灼伤。
// 地形列表由 config/custom-map.js 的 resolveArena 换算得到，存放在 state.terrain，对局中不变。
import { BALL_RADIUS, BASE_SPEED, DT } from '../../config/constants.js';
import { reflect } from './arena.js';

const SOLID_KINDS = new Set(['pillar', 'wall', 'bumper', 'crust']);
/** 出生点与道具要避开的地形。 */
const AVOIDED_KINDS = new Set([...SOLID_KINDS, 'lava', 'portal']);
const GROUND_PACE = { ice: 1.3, swamp: 0.6 };
const BELT_SPEED = 110;
const BUMPER_SPEED = BASE_SPEED * 1.5;
const BUMPER_SPREAD = 0.7;
/** 被魅惑等效果顶在障碍上时，两次撞墙结算的最小间隔。 */
const BOUNCE_LOCK_TICKS = 18;
const LAVA_PERIOD_TICKS = 60;
const LAVA_DAMAGE = 3;
/** 岩壳被小球撞这么多次后碎掉。 */
const CRUST_HITS = 3;

/** 点到地形边缘的带符号距离（内部为负）与朝外的单位法线。 */
function surface(item, x, y) {
  const dx = x - item.x;
  const dy = y - item.y;
  if (!item.angle) return surfaceAt(item, dx, dy);
  // 斜放的矩形：换到自身朝向里计算，再把法线转回来
  const cos = Math.cos(item.angle);
  const sin = Math.sin(item.angle);
  const { gap, normalX, normalY } = surfaceAt(item, dx * cos + dy * sin, dy * cos - dx * sin);
  return { gap, normalX: normalX * cos - normalY * sin, normalY: normalX * sin + normalY * cos };
}

/** 相对地形中心 (dx, dy) 处的边缘距离与法线，不考虑旋转。 */
function surfaceAt(item, dx, dy) {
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

/** 球的身体是否碰到这块地形。 */
export function coversBall(item, ball) {
  return surface(item, ball.x, ball.y).gap < ball.radius;
}

/** 该点放一颗球是否会与障碍重叠。 */
export function isBlocked(terrain, x, y) {
  return terrain.some((item) => SOLID_KINDS.has(item.kind) && surface(item, x, y).gap < BALL_RADIUS);
}

/** 球心在该点时是否碰到传送门。 */
export function isOnPortal(terrain, x, y) {
  return terrain.some((item) => item.kind === 'portal' && surface(item, x, y).gap < 0);
}

/** 该点是否避开了全部障碍、熔岩与传送门，且至少留出 margin 的距离。 */
export function isClear(terrain, x, y, margin) {
  return terrain.every((item) =>
    !AVOIDED_KINDS.has(item.kind) || surface(item, x, y).gap >= margin);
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

/** 传送门：球心进门后从另一扇随机的门出来，走出门外才能再次触发。 */
export function passPortals(ctx, ball) {
  const { terrain } = ctx.state;
  const entry = terrain.find((item) => item.kind === 'portal' && standsOn(item, ball));
  if (!entry) {
    ball.onPortal = false;
    return;
  }
  if (ball.onPortal) return;
  ball.onPortal = true;
  const exits = terrain.filter((item) => item.kind === 'portal' && item !== entry);
  if (!exits.length) return;
  const exit = ctx.pickRandom(exits);
  ctx.emit('terrain_warp', { ballId: ball.id, fromX: ball.x, fromY: ball.y, toX: exit.x, toY: exit.y });
  ctx.emit('trail_reset', { ballId: ball.id, reason: 'terrain_warp' });
  ball.x = exit.x;
  ball.y = exit.y;
  ball.trail = [];
}

/** 弹簧柱：朝法线附近的随机方向加速弹出。 */
function kick(ctx, ball, { normalX, normalY }) {
  const angle = Math.atan2(normalY, normalX) + (ctx.rng.next() - 0.5) * 2 * BUMPER_SPREAD;
  const speed = Math.max(BUMPER_SPEED, Math.hypot(ball.vx, ball.vy));
  ball.vx = Math.cos(angle) * speed;
  ball.vy = Math.sin(angle) * speed;
}

/** 岩壳碎掉，从场上消失。 */
export function crumble(ctx, crust) {
  ctx.emit('volcano_erupt', { ballId: crust.ownerId, action: 'crumble', x: crust.x, y: crust.y });
  ctx.destroyEntity(crust, { silent: true });
}

function crack(ctx, crust) {
  crust.hits += 1;
  if (crust.hits >= CRUST_HITS) crumble(ctx, crust);
  else ctx.emit('volcano_erupt', { ballId: crust.ownerId, action: 'crack', x: crust.x, y: crust.y });
}

/** 半径为 radius 的物体与障碍碰撞：推出重叠并反弹。返回最后一次反弹的接触面与障碍，没有则返回 null。 */
export function bounceBodyOffSolids(ctx, body, radius) {
  let hit = null;
  const { terrain, entities } = ctx.state;
  for (const item of entities.lava.length ? [...terrain, ...entities.lava] : terrain) {
    if (!SOLID_KINDS.has(item.kind)) continue;
    const contact = surface(item, body.x, body.y);
    if (contact.gap >= radius) continue;
    body.x += contact.normalX * (radius - contact.gap);
    body.y += contact.normalY * (radius - contact.gap);
    if (body.vx * contact.normalX + body.vy * contact.normalY >= 0) continue;
    if (item.kind === 'bumper') kick(ctx, body, contact);
    else reflect(body, contact);
    hit = { ...contact, item };
  }
  return hit;
}

/** 球撞上障碍；算作一次撞墙时返回墙法线，否则返回 null。 */
export function bounceOffSolids(ctx, ball) {
  const hit = bounceBodyOffSolids(ctx, ball, BALL_RADIUS);
  if (!hit || ball.solidLockUntil > ctx.tick) return null;
  ball.solidLockUntil = ctx.tick + BOUNCE_LOCK_TICKS;
  if (hit.item.kind === 'crust') crack(ctx, hit.item);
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
