// 纯净对局状态工厂（阶段 2.1 引擎内核）。
// 彻底取代基线 src/core/state.js 的全局单例 game / withGame：
// 每个 MatchEngine 实例持有独立的 state 对象，纯整数 tick 时钟 + 纯 ID 可序列化。
import {
  BALL_RADIUS,
  BASE_SPEED,
  DEFAULT_ARENA_WIDTH,
  DEFAULT_ARENA_HEIGHT,
} from '../config/constants.js';
import {
  SPAWN_ATTEMPTS,
  SPAWN_GAP_RATIO_LARGE_PARTY,
  SPAWN_GAP_RATIO_SMALL_PARTY,
  SPAWN_LARGE_PARTY_MIN,
  SPAWN_PAD_EXTRA,
} from '../config/balance.js';
import { ITEM_FIRST_TICK } from '../config/items.js';
import { resolveArena } from '../config/custom-map.js';
import { DEFAULT_MAP_KEY } from '../config/maps.js';
import { ENTITY_COLLECTIONS } from '../protocol/snapshot.js';
import { ROLE_BY_KEY, TRAINING_DUMMY } from '../config/catalog.js';
import { BOSS_BY_KEY, BOSS_FACTION, BOSS_UNIT_BY_KEY, SQUAD_FACTION } from '../config/bosses.js';
import { edgesOf, isInside, keepInside } from './rules/arena.js';
import { SPOT_GAP, openSpots } from './rules/open-space.js';
import { randomSpot } from './rules/placement.js';
import { isClear, pushOutOfSolids } from './rules/terrain.js';

const BOSS_SPOT_CANDIDATES = 16;
/** BOSS 与障碍、挑战者出生点之间至少留出的空隙。 */
const BOSS_CLEARANCE = 24;

/** 场地实体集合骨架：全部为纯记录数组（与 protocol ENTITY_COLLECTIONS 一一对应）。 */
export function createEntityCollections() {
  return Object.fromEntries(ENTITY_COLLECTIONS.map((kind) => [kind, []]));
}

/**
 * 出生点布局（等价复刻基线 match.js spawnPoints，随机源改为注入 rng）。
 * 前 SPAWN_ATTEMPTS 次在场地内随机撒点（保持最小间距并避开障碍、熔岩、传送门与斜边），失败后按圆环均分兜底。
 */
export function spawnPoints(count, width, height, rng, terrain = [], edges = []) {
  const pad = BALL_RADIUS + SPAWN_PAD_EXTRA;
  const gap = Math.max(
    4 * BALL_RADIUS,
    Math.min(width, height) * (count > SPAWN_LARGE_PARTY_MIN - 1
      ? SPAWN_GAP_RATIO_LARGE_PARTY
      : SPAWN_GAP_RATIO_SMALL_PARTY),
  );
  const pts = [];
  const scatter = (space) => {
    for (let i = 0; i < SPAWN_ATTEMPTS && pts.length < count; i++) {
      const x = pad + rng.next() * (width - 2 * pad);
      const y = pad + rng.next() * (height - 2 * pad);
      if (isClear(terrain, x, y, BALL_RADIUS) && isInside(edges, x, y, pad)
        && pts.every((p) => Math.hypot(p.x - x, p.y - y) >= space)) pts.push({ x, y });
    }
  };
  scatter(gap);
  // 非矩形场地放不下圆环兜底，先缩小间距再撒一轮。
  if (edges.length) scatter(SPOT_GAP);
  if (pts.length === count) return pts;
  // 仍放不下时改用逐格找出的空位，均匀取用。
  if (edges.length || terrain.length) {
    const spots = openSpots({ width, height, terrain, edges });
    if (spots.length >= count) return Array.from({ length: count }, (_, i) => spots[Math.floor((i * spots.length) / count)]);
  }
  const angle = rng.next() * 2 * Math.PI;
  return Array.from({ length: count }, (_, i) => {
    const a = angle + (i * 2 * Math.PI) / count;
    const point = {
      x: width / 2 + (width / 2 - pad) * Math.cos(a),
      y: height / 2 + (height / 2 - pad) * Math.sin(a),
    };
    keepInside(edges, point, pad);
    return pushOutOfSolids(terrain, point);
  });
}

/** 按注入 rng 随机方向以 BASE_SPEED 弹出一颗球。 */
export function launchBall({ rng }, ball) {
  const angle = rng.next() * 2 * Math.PI;
  ball.vx = BASE_SPEED * Math.cos(angle);
  ball.vy = BASE_SPEED * Math.sin(angle);
}

/** 开战弹射：全部球依次弹出（等价基线 randomLaunch）。 */
export function randomLaunch(state) {
  for (const ball of state.balls) launchBall(state, ball);
}

/** 内部球体工厂：状态 untilTick 用绝对 tick 表达，快照时映射为剩余计数。 */
function createBall(seat, slotIndex, id, position) {
  const unit = BOSS_UNIT_BY_KEY[seat.roleKey];
  const meta = seat.roleKey === TRAINING_DUMMY.key ? TRAINING_DUMMY : ROLE_BY_KEY[seat.roleKey];
  const { radius } = unit ?? { radius: BALL_RADIUS };
  const hp = seat.hp ?? meta.hp;
  return {
    id,
    slotIndex,
    roleKey: seat.roleKey,
    factionId: seat.factionId ?? `f${slotIndex}`,
    x: position.x,
    y: position.y,
    vx: 0,
    vy: 0,
    radius,
    bulk: radius - BALL_RADIUS,
    hp,
    maxHp: hp,
    shield: 0,
    alive: true,
    facingAngle: 0,
    roleState: {},
    trail: [],
    // 碰撞锁定窗口：键为对方球 id（44 tick 后自然过期）
    lockUntil: {},
    // 本轮重叠已结算标记：键为对方球 id（分离后清除）
    touchIds: {},
    // 护盾通用计数（任何持盾球累计；反伤奖励仅壁垒读取）
    blocks: 0,
    blockAtTick: -1,
    guardTick: -1,
    breakAtTick: -1,
    // 电火花（引擎级状态；快照 sparkTicks 镜像）
    spark: null,
    // 击退（御风阵风；快照 pushTicks 镜像）
    push: null,
    // 各类状态 untilTick（快照映射为剩余计数）
    stasisUntil: -1,
    slowUntil: -1,
    surfUntil: -1,
    phaseUntil: -1,
    charmUntil: -1,
    charmerId: null,
    furyUntil: -1,
    // 道具增益（快照 hasteTicks / powerTicks 镜像）
    hasteUntil: -1,
    powerUntil: -1,
    // 撞上地形障碍后，在此 tick 前不重复结算撞墙
    solidLockUntil: -1,
    // 正站在传送门上：走出去之前不再触发
    onPortal: false,
    // 扎根位置：BOSS 一方的球固定在这里，其他球为 null
    anchor: unit ? { ...position } : null,
    // 被震飞时的起落点与落地 tick，不在空中为 null
    airborne: null,
    // 咬合关系（吸血鬼 bite）：引擎级双向 id，快照 grappleTargetId/grappledById 镜像
    grappleTargetId: null,
    grappledById: null,
    // 寒气（霜法）：层数 0~3 + 过期绝对 tick（每层 -7% 移速）
    chill: 0,
    chillUntil: -1,
    // 血库（吸血鬼溢出存血，任何球可持有；上限 BLOOD_RESERVE_MAX）
    reserve: 0,
    // 冻结：倒计时 tick（被撞碎时置 1 提前解冻）
    frozenTicks: 0,
    fractured: false,
    freezeCasterId: null,
    // 击杀归因：最后一个伤害来源球 id
    lastKillerId: null,
  };
}

/**
 * 创建全新对局状态骨架（球体由 spawnBalls 按座位生成，roleState 由插件初始化）。
 * 纯工厂：不触碰任何模块级可变量。
 */
export function createMatchState({
  width = DEFAULT_ARENA_WIDTH,
  height = DEFAULT_ARENA_HEIGHT,
  mapKey = DEFAULT_MAP_KEY,
  customMap = null,
  itemsEnabled = false,
  rng,
  plugins,
}) {
  const { terrain, outline } = resolveArena({ mapKey, customMap, width, height });
  return {
    width,
    height,
    mapKey,
    customMap,
    terrain,
    edges: edgesOf(outline),
    itemsEnabled,
    nextItemTick: ITEM_FIRST_TICK,
    tick: 0,
    mode: 'ready',
    winnerFactionId: null,
    winnerBallId: null,
    isDraw: false,
    rng,
    plugins,
    nextBallId: 1,
    nextEid: 1,
    balls: [],
    // 车轮战候补：按上场顺序排列的 { roleKey, factionId, slotIndex }，其他玩法恒为空
    reserves: [],
    // 车轮战全部参战者，按上场顺序排列，开战后不变；其他玩法恒为空
    lineup: [],
    entities: createEntityCollections(),
    // 傀儡延迟传伤队列（步末统一结算，防递归）
    transfers: [],
  };
}

/**
 * 生成一颗球并加入场上：初始化球体 → 插件 initRoleState。
 * 必须在 ctx 构造完成后调用（插件初始化可能需要 ctx）。
 */
export function spawnBall(ctx, { slotIndex, ...seat }, position) {
  const { state } = ctx;
  const ball = createBall(seat, slotIndex, state.nextBallId, position);
  state.nextBallId += 1;
  // 插件契约：initRoleState 返回角色状态对象（返回式，全 25 插件一致）
  ball.roleState = state.plugins[seat.roleKey].initRoleState(ball, ctx);
  state.balls.push(ball);
  return ball;
}

/** 按座位生成球体，出生点随机（消耗 rng）。车轮战每队只有第一名上场，其余按座位顺序候补。 */
export function spawnBalls(ctx, seats, isRelay = false) {
  const { state } = ctx;
  const entrants = seats.map((seat, slotIndex) => ({ ...seat, slotIndex }));
  const isStarter = ({ factionId, slotIndex }) => !isRelay
    || entrants.findIndex((other) => other.factionId === factionId) === slotIndex;
  const starters = entrants.filter(isStarter);
  state.reserves = entrants.filter((entrant) => !isStarter(entrant));
  state.lineup = isRelay ? entrants : [];
  const positions = spawnPoints(starters.length, state.width, state.height, state.rng, state.terrain, state.edges);
  starters.forEach((entrant, i) => spawnBall(ctx, entrant, positions[i]));
}

/** 从随机空地里挑离场地中央最近的一处安放 BOSS。 */
function bossSpot(ctx, radius) {
  const { state } = ctx;
  const off = ({ x, y }) => Math.hypot(x - state.width / 2, y - state.height / 2);
  const spots = Array.from({ length: BOSS_SPOT_CANDIDATES }, () => randomSpot(ctx, radius + BOSS_CLEARANCE)).filter(Boolean);
  if (!spots.length) return spawnPoints(1, state.width, state.height, state.rng, state.terrain, state.edges)[0];
  return spots.reduce((best, spot) => (off(spot) < off(best) ? spot : best));
}

/** BOSS 战：挑战者全员同队，避开 BOSS 脚下出生。 */
export function spawnBossMatch(ctx, seats, bossKey) {
  const { state } = ctx;
  const boss = BOSS_BY_KEY[bossKey];
  const spot = bossSpot(ctx, boss.radius);
  const mound = { kind: 'pillar', ...spot, r: boss.radius + BOSS_CLEARANCE };
  const positions = spawnPoints(seats.length, state.width, state.height, state.rng, [...state.terrain, mound], state.edges);
  seats.forEach((seat, slotIndex) => spawnBall(ctx, { ...seat, slotIndex, factionId: SQUAD_FACTION }, positions[slotIndex]));
  spawnBall(ctx, {
    roleKey: bossKey, slotIndex: seats.length, factionId: BOSS_FACTION, hp: boss.hpPerSeat * seats.length,
  }, spot);
}
