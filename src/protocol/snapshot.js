// 快照序列化契约（Stage 2.0 冻结契约）。
// engine.snapshot() 返回 plain、无环、可无损 JSON 往返的对象：
// 不允许 Set、Map、函数、class 实例、循环引用；字段遵循本文件白名单。
// 快照主体列表叫 balls[]，唯一阵营字段叫 factionId（严禁冗余 teamId）。
// telemetry 一律纯数值 / 枚举 / 布尔（严禁中文展示文案），客户端负责拼装显示串。
import {
  BALL_RADIUS,
  BALL_STATUS_FIELDS,
  MATCH_MODES,
  NULLABLE_BALL_STATUS_FIELDS,
} from '../config/constants.js';
import { BOSS_UNIT_BY_KEY } from '../config/bosses.js';
import { ROLE_BY_KEY, TRAINING_DUMMY } from '../config/catalog.js';
import { CUSTOM_MAP_KEY } from '../config/custom-map.js';
import { DEFAULT_MAP_KEY, MAP_BY_KEY } from '../config/maps.js';

/** 快照 schema 版本。结构变更必须递增并同步校验器。 */
export const SNAPSHOT_SCHEMA_VERSION = 6;

/** 快照顶层字段白名单（frozen）。 */
export const SNAPSHOT_TOP_FIELDS = Object.freeze([
  'schemaVersion',
  'tick',
  'elapsed',
  'width',
  'height',
  'mapKey',
  'customMap',
  'mode',
  'winnerFactionId',
  'winnerBallId',
  'balls',
  'reserves',
  'lineup',
  'entities',
]);

/** 单个球体快照的字段白名单（frozen）。 */
export const BALL_SNAPSHOT_FIELDS = Object.freeze([
  'id',
  'slotIndex',
  'roleKey',
  'factionId',
  'alive',
  'x',
  'y',
  'vx',
  'vy',
  'radius',
  'hp',
  'maxHp',
  'shield',
  'facingAngle',
  'status',
  'roleState',
  'telemetry',
]);

/**
 * 场地实体集合的完整键名单（frozen）：
 * - 通用实体：beams（传送门光束）、shards（冰晶/碎片/飞胞等投射物）、wells（黑洞）、
 *   gusts（阵风）、boulders（陨石/爆骰）、links（傀儡牵线）、missiles（直飞/回旋投射物，
 *   含磁刃、空中炼金瓶、蜂群女王的工蜂（kind: 'bee'））。
 * - 角色场地原语：portals、thorns、walls、flames、honey、potions、mirrors、subOrbs、
 *   faults、heartTraps、timeMarks。
 * - 中立物：pickups（随机道具，kind 为 config/items.js 的道具 key，ownerId 恒为 null）。
 * - BOSS：lava（熔岩弹 bomb、岩浆滩 pool、熔岩流 stream，冷却后变为障碍 crust）。
 * 口径约定：御风使（legacyId 9）的约 24 点风轨轨迹不作为场地实体，固定存放在
 * ball.roleState.wake（Array<{ x, y, age }>，纯数值点列）；蜂群女王的工蜂统一归入
 * entities.missiles（kind: 'bee'）。
 * 每条记录全部为纯 ID 引用（eid / ownerId / ownerSlotIndex / progress + 各自数值字段），
 * 严禁持有对球体或其他实体的对象引用。
 */
export const ENTITY_COLLECTIONS = Object.freeze([
  'beams',
  'shards',
  'wells',
  'gusts',
  'boulders',
  'links',
  'missiles',
  'portals',
  'thorns',
  'walls',
  'flames',
  'honey',
  'potions',
  'mirrors',
  'subOrbs',
  'faults',
  'heartTraps',
  'timeMarks',
  'pickups',
  'lava',
]);

/** 牵线（links）记录的字段白名单（frozen）。 */
export const LINK_SNAPSHOT_FIELDS = Object.freeze([
  'eid',
  'ownerId',
  'ownerSlotIndex',
  'progress',
  'aId',
  'bId',
  'limit',
  'dist',
  'tensionRatio',
]);

/**
 * 27 角色 telemetry 字段契约：roleKey → { 字段: 类型标注 }（frozen）。
 * 类型标注同 events 约定；kind 字段恒等于 roleKey（字符串枚举）。
 * 字段清单逐项对齐原版 ui/hud.js statusText / extraStatus 与 ui/picker.js #demo-state
 * 的全部读数需求，引擎必须为每球提供完整字段：
 * - sword：撞墙层数、当前攻击、武器阶位（0..3，客户端映射武器名）
 * - vampire：是否咬住中、剩余吸附秒数、撞墙延长秒数、血库存量
 * - portal：传送门数量、下一扇门的剩余整秒
 * - shield：护盾值、当前盾击伤害
 * - garden：荆棘株数、下次播种剩余 tick、是否暂停（场上无行动）
 * - frost：冰晶发射剩余 tick、是否处于慢充（被吸血吸附时蓄力降为 1/8，与 gravity.chargingSlow 同名对齐）
 * - lightning：雷击剩余 tick（火花倒计时见 status.sparkTicks）
 * - charm：魅惑冷却剩余 tick、是否暂停
 * - gravity：黑洞冷却剩余 tick、是否处于慢充（持球吸附态）
 * - wind：风轨就绪剩余 tick（≥0；0 表示已布下）
 * - rock：落岩冷却剩余 tick、地裂是否激活
 * - magnet：出刃冷却剩余 tick、飞刃是否回程（null = 场上无刃）、刃是否就绪
 * - time：时印剩余 tick（null = 无时印）、回溯冷却剩余 tick、是否暂停、待结算回血量
 * - ember：火径段数
 * - hive：蜂群数量、下次孵化剩余 tick
 * - mirror：镜像是否在场、下次映照剩余 tick
 * - dice：当前骰面（null = 未掷）、下次掷骰剩余 tick、当前护盾值
 * - plague：感染人数、下次播毒剩余 tick
 * - tide：最后一道浪的方向（±1 横向、±2 纵向）、在场浪数、踏浪剩余 tick
 * - puppet：下次牵线剩余 tick
 * - split：子球数量、下次裂变剩余 tick
 * - rage：是否嗜血（生命低于阈值回血态）、下次猛冲剩余 tick、不屈无敌剩余 tick
 * - brew：当前药剂序号（0 = 红，1 = 蓝，2 = 金）、下次投药剩余 tick
 * - builder：墙数量、围城是否收拢、下次建墙剩余 tick
 * - ghost：虚化剩余 tick、下次虚化剩余 tick
 */
export const ROLE_TELEMETRY_FIELDS = Object.freeze({
  sword: Object.freeze({ kind: 'string', stacks: 'number', attack: 'number', tier: 'number' }),
  vampire: Object.freeze({ kind: 'string', biting: 'boolean', targetSeconds: 'number', bonusSeconds: 'number', reserve: 'number' }),
  portal: Object.freeze({ kind: 'string', gateCount: 'number', nextGateSeconds: 'number' }),
  shield: Object.freeze({ kind: 'string', shield: 'number', bashDamage: 'number' }),
  garden: Object.freeze({ kind: 'string', plantCount: 'number', sowTicksRemaining: 'number', paused: 'boolean' }),
  frost: Object.freeze({ kind: 'string', lanceTicksRemaining: 'number', chargingSlow: 'boolean' }),
  lightning: Object.freeze({ kind: 'string', strikeTicksRemaining: 'number' }),
  charm: Object.freeze({ kind: 'string', castTicksRemaining: 'number', paused: 'boolean' }),
  gravity: Object.freeze({ kind: 'string', wellTicksRemaining: 'number', chargingSlow: 'boolean' }),
  wind: Object.freeze({ kind: 'string', wakeTicksRemaining: 'number' }),
  rock: Object.freeze({ kind: 'string', dropTicksRemaining: 'number', faultActive: 'boolean' }),
  magnet: Object.freeze({ kind: 'string', bladeTicksRemaining: 'number', discReturning: ['boolean', 'null'], bladeReady: 'boolean' }),
  time: Object.freeze({ kind: 'string', markTicksRemaining: ['number', 'null'], rewindTicksRemaining: 'number', paused: 'boolean', pendingHeal: 'number' }),
  ember: Object.freeze({ kind: 'string', trailCount: 'number' }),
  hive: Object.freeze({ kind: 'string', beeCount: 'number', hatchTicksRemaining: 'number' }),
  mirror: Object.freeze({ kind: 'string', mirrorActive: 'boolean', castTicksRemaining: 'number' }),
  dice: Object.freeze({ kind: 'string', face: ['number', 'null'], rollTicksRemaining: 'number', shield: 'number' }),
  plague: Object.freeze({ kind: 'string', infectedCount: 'number', spreadTicksRemaining: 'number' }),
  tide: Object.freeze({ kind: 'string', flow: 'number', waveCount: 'number', surfTicks: 'number' }),
  puppet: Object.freeze({ kind: 'string', castTicksRemaining: 'number' }),
  split: Object.freeze({ kind: 'string', orbCount: 'number', fissionTicksRemaining: 'number' }),
  rage: Object.freeze({ kind: 'string', bloodthirsting: 'boolean', dashTicksRemaining: 'number', undyingTicksRemaining: 'number' }),
  brew: Object.freeze({ kind: 'string', reagentIndex: 'number', throwTicksRemaining: 'number' }),
  builder: Object.freeze({ kind: 'string', wallCount: 'number', siegeCollapsing: 'boolean', buildTicksRemaining: 'number' }),
  hunter: Object.freeze({ kind: 'string', diveTicks: 'number', castTicksRemaining: 'number' }),
  amber: Object.freeze({ kind: 'string', crystals: 'number', stored: 'number', castTicksRemaining: 'number' }),
  stitch: Object.freeze({ kind: 'string', pins: 'number', threads: 'number', castTicksRemaining: 'number' }),
  gladiator: Object.freeze({ kind: 'string', stanceTicks: 'number', spinning: 'boolean', castTicksRemaining: 'number' }),
  parasite: Object.freeze({ kind: 'string', hosts: 'number', larvae: 'number', maxGrowthPct: 'number' }),
  origami: Object.freeze({ kind: 'string', folds: 'number', warningTicks: 'number', castTicksRemaining: 'number' }),
  bomber: Object.freeze({ kind: 'string', bombTicks: 'number', carrierId: ['number', 'null'], castTicksRemaining: 'number' }),
  chest: Object.freeze({ kind: 'string', chests: 'number', enraged: 'number', castTicksRemaining: 'number' }),
  bubble: Object.freeze({ kind: 'string', bubbles: 'number', giants: 'number', castTicksRemaining: 'number' }),
  mimic: Object.freeze({ kind: 'string', copiedKey: ['string', 'null'], copied: ['object', 'null'], copyTicksRemaining: 'number', castTicksRemaining: 'number' }),
  referee: Object.freeze({ kind: 'string', rule: ['string', 'null'], ruleTicksRemaining: 'number', yellowCount: 'number', castTicksRemaining: 'number' }),
  angler: Object.freeze({ kind: 'string', hookActive: 'boolean', hookTicks: 'number', castTicksRemaining: 'number' }),
  shade: Object.freeze({ kind: 'string', stretchedCount: 'number', backstabs: 'number', castTicksRemaining: 'number' }),
  lux: Object.freeze({ kind: 'string', warningTicks: 'number', bounces: 'number', castTicksRemaining: 'number' }),
  tetro: Object.freeze({ kind: 'string', pieces: 'number', castTicksRemaining: 'number' }),
  sweeper: Object.freeze({ kind: 'string', minesLeft: 'number', boardTicks: 'number', castTicksRemaining: 'number' }),
  firework: Object.freeze({ kind: 'string', rockets: 'number', duds: 'number', castTicksRemaining: 'number' }),
  snake: Object.freeze({ kind: 'string', length: 'number', beans: 'number' }),
  cue: Object.freeze({ kind: 'string', shots: 'number', castTicksRemaining: 'number' }),
  paint: Object.freeze({ kind: 'string', fillPercent: 'number', castTicksRemaining: 'number' }),
  chef: Object.freeze({ kind: 'string', ingredients: 'number', cooking: 'boolean' }),
  drum: Object.freeze({ kind: 'string', combo: 'number', castTicksRemaining: 'number' }),
  snow: Object.freeze({ kind: 'string', size: 'number', piles: 'number' }),
  weather: Object.freeze({ kind: 'string', weather: 'string', level: 'number', castTicksRemaining: 'number' }),
  train: Object.freeze({ kind: 'string', cars: 'number', castTicksRemaining: 'number' }),
  cat: Object.freeze({ kind: 'string', mood: 'string' }),
  doll: Object.freeze({ kind: 'string', layers: 'number', castTicksRemaining: 'number' }),
  frog: Object.freeze({ kind: 'string', chain: 'number', airTicks: 'number', castTicksRemaining: 'number' }),
  spider: Object.freeze({ kind: 'string', threads: 'number', nets: 'number' }),
  ghost: Object.freeze({ kind: 'string', phaseTicksRemaining: 'number', castTicksRemaining: 'number' }),
});

/** BOSS 一方单位的 telemetry：是否进入第二阶段，喷发、熔岩流与地脉的剩余 tick。 */
export const BOSS_TELEMETRY_FIELDS = Object.freeze({
  kind: 'string', awake: 'boolean', castTicksRemaining: 'number', streamTicksRemaining: 'number', quakeTicksRemaining: 'number',
});

function telemetrySpecOf(roleKey) {
  if (roleKey === TRAINING_DUMMY.key) return { kind: 'string' };
  return BOSS_UNIT_BY_KEY[roleKey] ? BOSS_TELEMETRY_FIELDS : ROLE_TELEMETRY_FIELDS[roleKey];
}

/**
 * 构造一个符合契约的对局快照（冻结返回）。缺省 entities 为全空集合、balls 为空数组。
 * @param {object} fields tick、width、height、mode 等顶层字段。
 * @returns {Readonly<object>} 冻结的快照对象。
 */
export function createSnapshot({
  tick,
  elapsed = tick / 120,
  width,
  height,
  mapKey = DEFAULT_MAP_KEY,
  customMap = null,
  mode,
  winnerFactionId = null,
  winnerBallId = null,
  balls = [],
  reserves = [],
  lineup = [],
  entities,
}) {
  const snapshot = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    tick,
    elapsed,
    width,
    height,
    mapKey,
    customMap,
    mode,
    winnerFactionId,
    winnerBallId,
    balls,
    reserves,
    lineup,
    entities:
      entities ??
      Object.fromEntries(ENTITY_COLLECTIONS.map((kind) => [kind, []])),
  };
  assertSerializableSnapshot(snapshot);
  return Object.freeze(snapshot);
}

/**
 * 构造一个符合契约的球体快照（冻结返回）。缺省 status 全 0、roleState 空对象、
 * telemetry 仅含 kind。引擎随后按 ROLE_TELEMETRY_FIELDS 补全读数。
 * @param {object} fields 球体字段。
 * @returns {Readonly<object>} 冻结的球体快照。
 */
export function createBallSnapshot({
  id,
  slotIndex,
  roleKey,
  factionId,
  alive = true,
  x = 0,
  y = 0,
  vx = 0,
  vy = 0,
  radius = BALL_RADIUS,
  hp,
  maxHp,
  shield = 0,
  facingAngle = 0,
  status,
  roleState = {},
  telemetry,
}) {
  const zeroStatus = Object.fromEntries(
    BALL_STATUS_FIELDS.map((field) => [field, NULLABLE_BALL_STATUS_FIELDS.includes(field) ? null : 0]),
  );
  const ball = {
    id,
    slotIndex,
    roleKey,
    factionId,
    alive,
    x,
    y,
    vx,
    vy,
    radius,
    hp,
    maxHp,
    shield,
    facingAngle,
    status: status ?? zeroStatus,
    roleState,
    telemetry: telemetry ?? { kind: roleKey },
  };
  return Object.freeze(ball);
}

/**
 * 构造一条通用场地实体记录（冻结返回）：纯 ID 引用 + 数值字段。
 * @param {object} fields eid、ownerId、ownerSlotIndex、progress 与实体专属数值字段。
 * @returns {Readonly<object>} 冻结的实体记录。
 */
export function createEntityRecord({ eid, ownerId, ownerSlotIndex, progress, ...numericFields }) {
  return Object.freeze({ eid, ownerId, ownerSlotIndex, progress, ...numericFields });
}

/**
 * 构造一条傀儡牵线（links）记录：额外要求 aId、bId、limit、dist、tensionRatio。
 * tensionRatio 必须落在 [0, 1]。
 * @param {object} fields 含牵线专属字段的实体记录。
 * @returns {Readonly<object>} 冻结的牵线记录。
 */
export function createLinkRecord({ eid, ownerId, ownerSlotIndex, progress, aId, bId, limit, dist, tensionRatio }) {
  const link = Object.freeze({ eid, ownerId, ownerSlotIndex, progress, aId, bId, limit, dist, tensionRatio });
  const errors = validateLinkRecord(link);
  if (errors.length) throw new TypeError(`invalid link record: ${errors.join('; ')}`);
  return link;
}

/**
 * 校验球体 telemetry 是否满足其角色的字段契约。
 * @param {object} ball 含 roleKey 与 telemetry 的球体快照。
 * @returns {string[]} 违规描述数组，空数组表示通过。
 */
export function validateBallTelemetry(ball) {
  const spec = telemetrySpecOf(ball.roleKey);
  if (!spec) return [`unknown roleKey "${ball.roleKey}" in telemetry contract`];
  const telemetry = ball.telemetry;
  const errors = [];
  if (telemetry == null || typeof telemetry !== 'object' || Array.isArray(telemetry)) {
    return [`ball.telemetry must be a plain object for "${ball.roleKey}"`];
  }
  for (const [field, typeSpec] of Object.entries(spec)) {
    const allowed = Array.isArray(typeSpec) ? typeSpec : [typeSpec];
    const value = telemetry[field];
    if (value === undefined) {
      errors.push(`telemetry missing "${field}" for "${ball.roleKey}"`);
      continue;
    }
    if (!allowed.some((kind) => FIELD_TYPE_CHECKS[kind](value))) {
      errors.push(`telemetry.${field} must be ${allowed.join('|')} for "${ball.roleKey}"`);
    }
  }
  if (telemetry.kind !== ball.roleKey) {
    errors.push(`telemetry.kind must equal roleKey ("${ball.roleKey}")`);
  }
  const unknownKeys = Object.keys(telemetry).filter((key) => !(key in spec));
  for (const key of unknownKeys) errors.push(`unknown telemetry field "${key}" for "${ball.roleKey}"`);
  // 模仿者借来的技能读数，按被模仿角色的契约校验。
  if (telemetry.copied) errors.push(...validateBallTelemetry({ roleKey: telemetry.copiedKey, telemetry: telemetry.copied }));
  return errors;
}

const FIELD_TYPE_CHECKS = {
  number: (value) => typeof value === 'number' && Number.isFinite(value),
  string: (value) => typeof value === 'string',
  boolean: (value) => typeof value === 'boolean',
  array: (value) => Array.isArray(value),
  object: (value) => value !== null && typeof value === 'object' && !Array.isArray(value),
  null: (value) => value === null,
};

/** 校验车轮战的候补与参战名单。 */
function validateSeats(field, seats) {
  if (!Array.isArray(seats)) return [`snapshot.${field} must be an array`];
  return seats.flatMap(({ slotIndex, roleKey, factionId }, index) => (
    Number.isInteger(slotIndex) && ROLE_BY_KEY[roleKey] && typeof factionId === 'string'
      ? []
      : [`${field}[${index}] must be { slotIndex, roleKey, factionId }`]
  ));
}

/**
 * 校验快照的整体可序列化契约。
 * @param {object} snapshot 待校验快照。
 * @returns {string[]} 违规描述数组，空数组表示通过。
 */
export function validateSnapshot(snapshot) {
  const errors = [];
  if (snapshot == null || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return ['snapshot must be a plain object'];
  }
  for (const key of Object.keys(snapshot)) {
    if (!SNAPSHOT_TOP_FIELDS.includes(key)) errors.push(`unknown top-level field "${key}"`);
  }
  if (snapshot.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) {
    errors.push(`snapshot.schemaVersion must be ${SNAPSHOT_SCHEMA_VERSION}`);
  }
  if (!Number.isInteger(snapshot.tick) || snapshot.tick < 0) {
    errors.push('snapshot.tick must be a non-negative integer');
  }
  if (typeof snapshot.elapsed !== 'number' || !Number.isFinite(snapshot.elapsed) || snapshot.elapsed < 0) {
    errors.push('snapshot.elapsed must be a non-negative finite number');
  }
  for (const key of ['width', 'height']) {
    if (typeof snapshot[key] !== 'number' || !Number.isFinite(snapshot[key]) || snapshot[key] <= 0) {
      errors.push(`snapshot.${key} must be a positive finite number`);
    }
  }
  if (snapshot.mapKey === CUSTOM_MAP_KEY ? !snapshot.customMap : !MAP_BY_KEY[snapshot.mapKey] || snapshot.customMap) {
    errors.push('snapshot.mapKey must be a MAP_CATALOG key, or "custom" together with customMap');
  }
  if (!MATCH_MODES.includes(snapshot.mode)) {
    errors.push(`snapshot.mode must be one of ${MATCH_MODES.join(', ')}`);
  }
  if (
    snapshot.winnerFactionId !== null &&
    (typeof snapshot.winnerFactionId !== 'string' || snapshot.winnerFactionId.length === 0)
  ) {
    errors.push('snapshot.winnerFactionId must be a non-empty string or null');
  }
  if (snapshot.winnerBallId !== null && !Number.isInteger(snapshot.winnerBallId)) {
    errors.push('snapshot.winnerBallId must be an integer or null');
  }
  if (!Array.isArray(snapshot.balls)) {
    errors.push('snapshot.balls must be an array');
  } else {
    snapshot.balls.forEach((ball, index) => {
      for (const error of validateBallSnapshot(ball)) errors.push(`balls[${index}]: ${error}`);
    });
  }
  errors.push(...validateSeats('reserves', snapshot.reserves), ...validateSeats('lineup', snapshot.lineup));
  const entities = snapshot.entities;
  if (entities == null || typeof entities !== 'object' || Array.isArray(entities)) {
    errors.push('snapshot.entities must be a plain object');
  } else {
    for (const key of Object.keys(entities)) {
      if (!ENTITY_COLLECTIONS.includes(key)) errors.push(`unknown entity collection "${key}"`);
    }
    for (const kind of ENTITY_COLLECTIONS) {
      if (!Array.isArray(entities[kind])) errors.push(`entities.${kind} must be an array`);
      else if (kind === 'links') {
        entities[kind].forEach((link, index) => {
          for (const error of validateLinkRecord(link)) errors.push(`entities.links[${index}]: ${error}`);
        });
      } else {
        entities[kind].forEach((record, index) => {
          for (const error of validateEntityRecord(record)) {
            errors.push(`entities.${kind}[${index}]: ${error}`);
          }
        });
      }
    }
  }
  return errors;
}

/**
 * 断言快照满足全部序列化契约，违规时抛出 TypeError：
 * 顶层/球体/实体字段白名单、无 teamId、无 Set/Map/函数/循环引用、
 * JSON 往返（parse(stringify(snapshot))）与原对象深度等价。
 * @param {object} snapshot 待校验快照。
 * @returns {void}
 */
export function assertSerializableSnapshot(snapshot) {
  assertDeepSerializable(snapshot, 'snapshot', new WeakSet());
  const errors = validateSnapshot(snapshot);
  if (errors.length) throw new TypeError(`invalid snapshot: ${errors.join('; ')}`);
  const roundTrip = JSON.parse(JSON.stringify(snapshot));
  try {
    assertDeepEqual(roundTrip, snapshot);
  } catch (error) {
    throw new TypeError(`snapshot is not JSON round-trip stable: ${error.message}`);
  }
}

function validateBallSnapshot(ball) {
  if (ball == null || typeof ball !== 'object' || Array.isArray(ball)) {
    return ['ball must be a plain object'];
  }
  const errors = [];
  const keys = Object.keys(ball);
  for (const key of keys) {
    if (!BALL_SNAPSHOT_FIELDS.includes(key)) {
      if (key === 'teamId') {
        errors.push('redundant "teamId" is forbidden; use factionId as the sole faction field');
      } else {
        errors.push(`unknown ball field "${key}"`);
      }
    }
  }
  for (const key of ['id', 'slotIndex']) {
    if (!Number.isInteger(ball[key]) || ball[key] < 0) {
      errors.push(`ball.${key} must be a non-negative integer`);
    }
  }
  if (typeof ball.roleKey !== 'string' || !telemetrySpecOf(ball.roleKey)) {
    errors.push(`ball.roleKey must be a ROLE_CATALOG key, got ${JSON.stringify(ball.roleKey)}`);
  }
  if (typeof ball.factionId !== 'string' || ball.factionId.length === 0) {
    errors.push('ball.factionId must be a non-empty string');
  }
  if (typeof ball.alive !== 'boolean') errors.push('ball.alive must be a boolean');
  for (const key of ['x', 'y', 'vx', 'vy', 'hp', 'maxHp', 'shield', 'facingAngle']) {
    if (typeof ball[key] !== 'number' || !Number.isFinite(ball[key])) {
      errors.push(`ball.${key} must be a finite number`);
    }
  }
  if (!(ball.radius > 0)) errors.push('ball.radius must be a positive number');
  const status = ball.status;
  if (status == null || typeof status !== 'object' || Array.isArray(status)) {
    errors.push('ball.status must be a plain object');
  } else {
    for (const key of Object.keys(status)) {
      if (!BALL_STATUS_FIELDS.includes(key)) errors.push(`unknown ball.status field "${key}"`);
    }
    for (const field of BALL_STATUS_FIELDS) {
      const nullable = NULLABLE_BALL_STATUS_FIELDS.includes(field);
      const value = status[field];
      if (nullable ? value !== null && !Number.isInteger(value) : !Number.isInteger(value) || value < 0) {
        errors.push(`ball.status.${field} must be ${nullable ? 'an integer or null' : 'a non-negative integer'}`);
      }
    }
  }
  if (ball.roleState == null || typeof ball.roleState !== 'object' || Array.isArray(ball.roleState)) {
    errors.push('ball.roleState must be a plain object');
  }
  for (const error of validateBallTelemetry(ball)) errors.push(error);
  return errors;
}

function validateEntityRecord(record) {
  if (record == null || typeof record !== 'object' || Array.isArray(record)) {
    return ['entity record must be a plain object'];
  }
  const errors = [];
  if (!Number.isInteger(record.eid) || record.eid < 0) errors.push('entity.eid must be a non-negative integer');
  if (!(record.ownerId === null || Number.isInteger(record.ownerId))) {
    errors.push('entity.ownerId must be an integer ball id or null');
  }
  if (!Number.isInteger(record.ownerSlotIndex) || record.ownerSlotIndex < 0) {
    errors.push('entity.ownerSlotIndex must be a non-negative integer');
  }
  if (typeof record.progress !== 'number' || !Number.isFinite(record.progress) || record.progress < 0 || record.progress > 1) {
    errors.push('entity.progress must be a number in [0, 1]');
  }
  return errors;
}

function validateLinkRecord(record) {
  const errors = validateEntityRecord(record);
  for (const key of LINK_SNAPSHOT_FIELDS) {
    if (!(key in record)) errors.push(`link record missing "${key}"`);
  }
  for (const key of ['aId', 'bId']) {
    if (!Number.isInteger(record[key])) errors.push(`link.${key} must be an integer ball id`);
  }
  for (const key of ['limit', 'dist']) {
    if (typeof record[key] !== 'number' || !Number.isFinite(record[key]) || record[key] < 0) {
      errors.push(`link.${key} must be a non-negative finite number`);
    }
  }
  if (
    typeof record.tensionRatio !== 'number' ||
    !Number.isFinite(record.tensionRatio) ||
    record.tensionRatio < 0 ||
    record.tensionRatio > 1
  ) {
    errors.push('link.tensionRatio must be a number in [0, 1]');
  }
  return errors;
}

/** 深度检查：仅允许 null / number / string / boolean / plain object / array。 */
function assertDeepSerializable(value, path, seen) {
  if (value === null) return;
  const type = typeof value;
  if (type === 'string' || type === 'boolean') return;
  if (type === 'number') {
    if (!Number.isFinite(value)) throw new TypeError(`${path} contains a non-finite number`);
    return;
  }
  if (type === 'undefined' || type === 'function' || type === 'symbol' || type === 'bigint') {
    throw new TypeError(`${path} contains a non-serializable ${type}`);
  }
  if (value instanceof Set) throw new TypeError(`${path} contains a Set (forbidden)`);
  if (value instanceof Map) throw new TypeError(`${path} contains a Map (forbidden)`);
  if (seen.has(value)) throw new TypeError(`${path} contains a circular reference`);
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertDeepSerializable(item, `${path}[${index}]`, seen));
    seen.delete(value);
    return;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new TypeError(`${path} is not a plain object (constructor ${value.constructor?.name ?? 'unknown'})`);
  }
  for (const [key, item] of Object.entries(value)) {
    assertDeepSerializable(item, `${path}.${key}`, seen);
  }
  seen.delete(value);
}

/** 深度相等（用于 JSON 往返稳定性检查）。 */
function assertDeepEqual(actual, expected, path = 'snapshot') {
  if (actual === expected) return;
  if (actual === null || expected === null || typeof actual !== typeof expected) {
    throw new Error(`${path} mismatch after round-trip`);
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) {
      throw new Error(`${path} array length mismatch after round-trip`);
    }
    expected.forEach((item, index) => assertDeepEqual(actual[index], item, `${path}[${index}]`));
    return;
  }
  if (typeof expected === 'object') {
    const expectedKeys = Object.keys(expected).sort();
    const actualKeys = Object.keys(actual).sort();
    if (expectedKeys.join(',') !== actualKeys.join(',')) {
      throw new Error(`${path} object keys mismatch after round-trip`);
    }
    for (const key of expectedKeys) assertDeepEqual(actual[key], expected[key], `${path}.${key}`);
    return;
  }
  if (actual !== expected) throw new Error(`${path} value mismatch after round-trip`);
}
