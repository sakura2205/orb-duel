// 对局控制命令契约（Stage 2.0 冻结契约）。
// 命令是客户端 → 引擎的单向纯数据消息：全部为 plain object，可无损 JSON 序列化，
// 不携带函数、DOM 引用或循环结构。事件名遵循全小写 snake_case；命令名按本契约定义。
import { MIN_SEATS, MAX_SEATS } from '../config/constants.js';
import { validateCustomMap } from '../config/custom-map.js';
import { MAP_BY_KEY } from '../config/maps.js';
import { BOSS_BY_KEY, SQUAD_SIZE_MIN } from '../config/bosses.js';
import { validateRelaySeats } from '../config/teams.js';

/**
 * 座位配置：一个出战席的角色选择。
 * - roleKey：角色 key（src/config/catalog.js 的 ROLE_CATALOG），如 'sword'。
 * - factionId：可选阵营标识（如 'f0'）。标准 FFA 下由引擎按座位序默认分配，无需显式指定。
 * 同一 roleKey 可在多个座位重复出现（原版"可重复选择"）。
 *
 * @typedef {object} SeatConfig
 * @property {string} roleKey 角色 key。
 * @property {string} [factionId] 可选阵营标识。
 */

/** 全部命令类型（值即命令名， frozen）。 */
export const COMMAND_TYPES = Object.freeze({
  CONFIGURE: 'configure',
  START: 'start',
  PAUSE: 'pause',
  RESUME: 'resume',
  RESET: 'reset',
  LOAD_SCENARIO: 'loadScenario',
  STEP: 'step',
});

/** 每种命令的负载字段约定：字段名 → 约束描述（仅作契约文档与校验依据）。 */
export const COMMAND_PAYLOAD_FIELDS = Object.freeze({
  configure: Object.freeze({
    width: '正数，场地逻辑宽度，范围 ARENA_SIZE_MIN..ARENA_SIZE_MAX',
    height: '正数，场地逻辑高度，范围 ARENA_SIZE_MIN..ARENA_SIZE_MAX',
    seats: 'SeatConfig 数组，长度 MIN_SEATS..MAX_SEATS；车轮战改按队伍数量与每队人数限制',
    relay: '可选布尔，车轮战：同阵营按座位顺序轮流上场，每队同时只有一颗球在场，缺省关闭',
    boss: '可选 BOSS key（BOSS_CATALOG）：全部座位同队挑战它，至少 1 人，不能与 relay 同用',
    mapKey: '可选地图 key（MAP_CATALOG），缺省为经典空场',
    customMap: '可选自制地图（config/custom-map.js），提供时忽略 mapKey，尺寸须与场地一致',
    items: '可选布尔，是否刷新随机道具，缺省关闭',
    seed: '可选非负整数，重建对局时的 RNG 种子',
  }),
  start: Object.freeze({}),
  pause: Object.freeze({}),
  resume: Object.freeze({}),
  reset: Object.freeze({ seed: '可选非负整数，缺省沿用当前种子' }),
  loadScenario: Object.freeze({
    scenarioId: '非空字符串，场景标识（src/engine/scenarios 提供的确定性场景）',
    seed: '可选非负整数，注入确定性 RNG 的种子',
  }),
  step: Object.freeze({
    ticks: '正整数，本次推进的固定步数（缺省为 1）',
  }),
});

const SEAT_REQUIRED_KEYS = ['roleKey'];
const SEAT_ALLOWED_KEYS = ['roleKey', 'factionId'];

/**
 * 构造一个座位配置，冻结后返回。
 * @param {SeatConfig} seat 座位配置。
 * @returns {Readonly<SeatConfig>} 冻结的座位配置。
 */
export function createSeatConfig(seat) {
  const errors = validateSeatConfig(seat);
  if (errors.length) throw new TypeError(`invalid SeatConfig: ${errors.join('; ')}`);
  return Object.freeze({ roleKey: seat.roleKey, ...(seat.factionId != null ? { factionId: seat.factionId } : {}) });
}

/**
 * 校验座位配置。
 * @param {SeatConfig} seat 待校验对象。
 * @returns {string[]} 违规描述数组，空数组表示通过。
 */
export function validateSeatConfig(seat) {
  const errors = [];
  if (seat == null || typeof seat !== 'object' || Array.isArray(seat)) {
    return [`seat must be a plain object, got ${describe(seat)}`];
  }
  for (const key of Object.keys(seat)) {
    if (!SEAT_ALLOWED_KEYS.includes(key)) errors.push(`unknown seat field "${key}"`);
  }
  for (const key of SEAT_REQUIRED_KEYS) {
    if (typeof seat[key] !== 'string' || seat[key].length === 0) {
      errors.push(`seat.${key} must be a non-empty string`);
    }
  }
  if (seat.factionId != null && (typeof seat.factionId !== 'string' || seat.factionId.length === 0)) {
    errors.push('seat.factionId must be a non-empty string when present');
  }
  return errors;
}

/**
 * 基础命令工厂：统一附加命令名并冻结。
 * @param {string} type COMMAND_TYPES 中的命令名。
 * @param {object} [payload] 命令负载（默认空对象）。
 * @returns {Readonly<object>} 冻结的命令对象，形如 { type, ...payload }。
 */
function createCommand(type, payload = {}) {
  return Object.freeze({ type, ...payload });
}

/**
 * configure：配置场地尺寸与出战座位（尚未开战）。
 * @param {object} args
 * @param {number} args.width 场地逻辑宽度。
 * @param {number} args.height 场地逻辑高度。
 * @param {SeatConfig[]} args.seats 出战座位（2～8 个；车轮战见 config/teams.js）。
 * @param {boolean} [args.relay] 是否车轮战。
 * @param {string} [args.boss] BOSS key，提供时全部座位同队挑战它。
 * @param {string} [args.mapKey] 地图 key。
 * @param {object} [args.customMap] 自制地图，优先于 mapKey。
 * @param {boolean} [args.items] 是否刷新随机道具。
 * @returns {Readonly<object>} 冻结的 configure 命令。
 */
export function createConfigureCommand({ width, height, seats, relay, boss, mapKey, customMap, items, seed }) {
  return createCommand(COMMAND_TYPES.CONFIGURE, {
    width,
    height,
    seats,
    ...(relay != null ? { relay } : {}),
    ...(boss != null ? { boss } : {}),
    ...(mapKey != null ? { mapKey } : {}),
    ...(customMap != null ? { customMap } : {}),
    ...(items != null ? { items } : {}),
    ...(seed != null ? { seed } : {}),
  });
}

/** start：从 ready 状态开战。 */
export function createStartCommand() {
  return createCommand(COMMAND_TYPES.START);
}

/** pause：暂停对局（仅 running 状态有效）。 */
export function createPauseCommand() {
  return createCommand(COMMAND_TYPES.PAUSE);
}

/** resume：恢复对局（仅 paused 状态有效）。 */
export function createResumeCommand() {
  return createCommand(COMMAND_TYPES.RESUME);
}

/** reset：清空对局回到 ready 状态。 */
export function createResetCommand({ seed } = {}) {
  return createCommand(COMMAND_TYPES.RESET, seed != null ? { seed } : {});
}

/**
 * loadScenario：加载确定性场景（技能演示/回归脚本），配合 ScriptedRng 复现固定结果。
 * @param {object} args
 * @param {string} args.scenarioId 场景标识。
 * @param {number} [args.seed] 确定性 RNG 种子。
 * @returns {Readonly<object>} 冻结的 loadScenario 命令。
 */
export function createLoadScenarioCommand({ scenarioId, seed }) {
  return createCommand(COMMAND_TYPES.LOAD_SCENARIO, {
    scenarioId,
    ...(seed != null ? { seed } : {}),
  });
}

/**
 * step：手动推进固定步（步进调试/回放）。
 * @param {object} [args]
 * @param {number} [args.ticks] 推进的固定步数，默认 1。
 * @returns {Readonly<object>} 冻结的 step 命令。
 */
export function createStepCommand({ ticks } = {}) {
  return createCommand(COMMAND_TYPES.STEP, ticks != null ? { ticks } : {});
}

/**
 * 校验命令结构与负载字段。
 * @param {object} command 待校验命令。
 * @returns {string[]} 违规描述数组，空数组表示通过。
 */
export function validateCommand(command) {
  const errors = [];
  if (command == null || typeof command !== 'object' || Array.isArray(command)) {
    return [`command must be a plain object, got ${describe(command)}`];
  }
  if (Object.getPrototypeOf(command) !== Object.prototype && Object.getPrototypeOf(command) !== null) {
    errors.push('command must be a plain object');
  }
  const keys = Object.keys(command);
  const knownTypes = Object.values(COMMAND_TYPES);
  if (!keys.includes('type')) return ['command.type is required'];
  if (typeof command.type !== 'string' || !knownTypes.includes(command.type)) {
    return [`command.type must be one of ${knownTypes.join(', ')}`];
  }
  const allowedKeys = ['type', ...Object.keys(COMMAND_PAYLOAD_FIELDS[command.type])];
  for (const key of keys) {
    if (!allowedKeys.includes(key)) errors.push(`unknown field "${key}" for ${command.type}`);
  }

  if (command.seed != null && (!Number.isInteger(command.seed) || command.seed < 0)) {
    errors.push('command.seed must be a non-negative integer when present');
  }
  switch (command.type) {
    case COMMAND_TYPES.CONFIGURE: {
      for (const key of ['width', 'height']) {
        const value = command[key];
        if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
          errors.push(`command.${key} must be a positive finite number`);
        }
      }
      if (command.mapKey != null && !MAP_BY_KEY[command.mapKey]) {
        errors.push(`command.mapKey must be a MAP_CATALOG key, got ${command.mapKey}`);
      }
      if (command.customMap != null) {
        errors.push(...validateCustomMap(command.customMap).map((error) => `command.customMap: ${error}`));
      }
      for (const key of ['items', 'relay']) {
        if (command[key] != null && typeof command[key] !== 'boolean') {
          errors.push(`command.${key} must be a boolean when present`);
        }
      }
      if (command.boss != null && !BOSS_BY_KEY[command.boss]) {
        errors.push(`command.boss must be a BOSS_CATALOG key, got ${command.boss}`);
      }
      if (command.boss != null && command.relay) errors.push('command.boss cannot be combined with relay');
      const minSeats = command.boss != null ? SQUAD_SIZE_MIN : MIN_SEATS;
      const seats = command.seats;
      if (!Array.isArray(seats)) {
        errors.push('command.seats must be an array of SeatConfig');
      } else {
        if (seats.length < minSeats) errors.push(`command.seats needs at least ${minSeats} entries`);
        if (!command.relay && seats.length > MAX_SEATS) errors.push(`command.seats allows at most ${MAX_SEATS} entries`);
        seats.forEach((seat, index) => {
          for (const seatError of validateSeatConfig(seat)) {
            errors.push(`command.seats[${index}]: ${seatError}`);
          }
        });
        if (command.relay && !errors.length) {
          errors.push(...validateRelaySeats(seats).map((error) => `command.seats: ${error}`));
        }
      }
      break;
    }
    case COMMAND_TYPES.LOAD_SCENARIO: {
      if (typeof command.scenarioId !== 'string' || command.scenarioId.length === 0) {
        errors.push('command.scenarioId must be a non-empty string');
      }
      break;
    }
    case COMMAND_TYPES.STEP: {
      if (
        command.ticks != null &&
        (typeof command.ticks !== 'number' || !Number.isInteger(command.ticks) || command.ticks <= 0)
      ) {
        errors.push('command.ticks must be a positive integer when present');
      }
      break;
    }
    default:
      break;
  }
  return errors;
}

function describe(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}
