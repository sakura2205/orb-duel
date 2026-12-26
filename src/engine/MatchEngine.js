// MatchEngine（阶段 2.1 引擎内核）：确定性对局引擎公开 API。
// 冻结契约（前端依赖，签名不得改动）：
// - constructor(options = { width, height, seats, relay, boss, mapKey, customMap, items, seed = 1, rng, roleRegistry })
// - dispatch(command)：configure/start/pause/resume/reset/loadScenario/step
// - step(ticks = 1)：120Hz 固定步推进，返回 { snapshot, events }
// - snapshot()：冻结快照，100% 通过 assertSerializableSnapshot
// - drainEvents()：一次性取走事件队列
// - exportState() / importState(saved)：JSON 往返后逐字节等价续跑
import { ROLE_BY_KEY } from '../config/catalog.js';
import {
  ARENA_SIZE_MAX,
  ARENA_SIZE_MIN,
  DEFAULT_ARENA_HEIGHT,
  DEFAULT_ARENA_WIDTH,
  MATCH_MODES,
  MAX_SEATS,
  MIN_SEATS,
  PREVIEW_ARENA_HEIGHT,
  TICK_HZ,
} from '../config/constants.js';
import { CUSTOM_MAP_KEY, resolveArena, validateCustomMap } from '../config/custom-map.js';
import { DEFAULT_MAP_KEY, MAP_BY_KEY } from '../config/maps.js';
import { validateRelaySeats } from '../config/teams.js';
import { BOSS_BY_KEY, SQUAD_SIZE_MIN } from '../config/bosses.js';
import { edgesOf } from './rules/arena.js';
import { inspectArena } from './rules/open-space.js';
import { COMMAND_TYPES, validateCommand } from '../protocol/commands.js';
import {
  assertSerializableSnapshot,
  createBallSnapshot,
  createSnapshot,
  validateSnapshot,
} from '../protocol/snapshot.js';
import { createContext } from './context.js';
import { createMatchState, randomLaunch, spawnBalls, spawnBossMatch } from './state.js';
import { isOnStage } from './pipeline/relay.js';
import { BOSS_PLUGINS } from './bosses/volcano.js';
import { stepOnce } from './pipeline/step.js';
import { createRng, createScriptedRng } from './rng.js';
import { ROLE_PLUGINS, validateRegistryCompleteness } from './roles/index.js';
import { buildScenarioPlan, dummyPlugin, applyCue } from './scenarios/index.js';

const EXPORT_FORMAT_VERSION = 2;

/** 构建球体快照：内部 untilTick 绝对 tick 映射为剩余计数（BALL_STATUS_FIELDS 契约）。 */
function buildBallSnapshot(ctx, ball) {
  const { state } = ctx;
  const tick = state.tick;
  // 朝向角：速度可观时更新，否则保留上次朝向（等价渲染层语义）
  if (Math.hypot(ball.vx, ball.vy) > 1) {
    ball.facingAngle = Math.atan2(ball.vy, ball.vx);
  }
  const charmActive = ball.charmUntil > tick && ball.charmerId != null;
  // 多个瘟疫施法者各自计时，剩余时间取存活来源的最大值。
  let plagueTicks = 0;
  if (ball.alive) {
    for (const owner of state.balls) {
      if (owner.alive && owner.roleKey === 'plague') {
        plagueTicks = Math.max(plagueTicks, (owner.roleState.hits[ball.id] ?? 0) - tick);
      }
    }
  }
  const plugin = state.plugins[ball.roleKey];
  return createBallSnapshot({
    id: ball.id,
    slotIndex: ball.slotIndex,
    roleKey: ball.roleKey,
    factionId: ball.factionId,
    alive: ball.alive && ball.hp > 0,
    x: ball.x,
    y: ball.y,
    vx: ball.vx,
    vy: ball.vy,
    radius: ball.radius,
    hp: ball.hp,
    maxHp: ball.maxHp,
    shield: ball.shield,
    facingAngle: ball.facingAngle,
    status: {
      frozenTicks: Math.max(0, ball.frozenTicks),
      stasisTicks: Math.max(0, ball.stasisUntil - tick),
      charmedTicks: charmActive ? ball.charmUntil - tick : 0,
      charmedById: charmActive ? ball.charmerId : null,
      invulnerableTicks: Math.max(0, ball.furyUntil - tick),
      phasedTicks: Math.max(0, ball.phaseUntil - tick),
      chillStacks: ball.chill,
      sparkTicks: ball.spark ? Math.max(0, ball.spark.endTick - tick) : 0,
      plagueTicks,
      grappleTargetId: ball.grappleTargetId ?? null,
      grappledById: ball.grappledById ?? null,
      pushTicks: ball.push ? Math.max(0, ball.push.untilTick - tick) : 0,
      slowTicks: Math.max(0, ball.slowUntil - tick),
      surfTicks: Math.max(0, ball.surfUntil - tick),
      hasteTicks: Math.max(0, ball.hasteUntil - tick),
      powerTicks: Math.max(0, ball.powerUntil - tick),
      airborneTicks: ball.airborne ? Math.max(0, ball.airborne.untilTick - tick) : 0,
    },
    roleState: ball.roleState,
    telemetry: plugin.getTelemetry(ball, ctx),
  });
}

/** 构建场地实体快照：为每条记录补 progress（0~1 生命周期进度）。 */
function buildEntityCollections(ctx) {
  const { state } = ctx;
  const tick = state.tick;
  const result = {};
  for (const [collection, records] of Object.entries(state.entities)) {
    result[collection] = records.map((record) => {
      const span = record.life;
      const progress = Number.isFinite(span) && span > 0
        ? Math.min(1, Math.max(0, (tick - record.born) / span))
        : 0;
      return { ...record, progress: record.progress ?? progress };
    });
  }
  return result;
}

/** 地图配置：自制地图优先于地图 key；数据复制并冻结，外部继续编辑不影响对局。 */
function normalizeMap({ mapKey = DEFAULT_MAP_KEY, customMap = null }) {
  if (!customMap) return { mapKey, customMap: null };
  const { name, shape, width, height, corners, terrain } = structuredClone(customMap);
  [...corners, ...terrain, corners, terrain].forEach(Object.freeze);
  return { mapKey: CUSTOM_MAP_KEY, customMap: Object.freeze({ name, shape, width, height, corners, terrain }) };
}

function normalizeSeats(seats) {
  return seats.map((seat) => ({
    roleKey: seat.roleKey,
    ...(seat.factionId != null ? { factionId: seat.factionId } : {}),
  }));
}

export class MatchEngine {
  #config;
  #registry;
  #ctx;
  #pendingEvents = [];

  constructor(options = {}) {
    const width = options.width ?? DEFAULT_ARENA_WIDTH;
    const height = options.height ?? DEFAULT_ARENA_HEIGHT;
    const seats = options.seats ?? [{ roleKey: 'sword' }, { roleKey: 'vampire' }];
    this.#assertArena(width, height);
    this.#assertSeats(seats, options);
    this.#assertMap(options, width, height);
    // 插件注册表：默认全 27 角色；注入 registry 必须覆盖全部 catalog 角色且逐个通过校验
    const registry = options.roleRegistry ?? ROLE_PLUGINS;
    const registryErrors = validateRegistryCompleteness(registry);
    if (registryErrors.length) {
      throw new TypeError(`invalid roleRegistry: ${registryErrors.join('; ')}`);
    }
    this.#registry = { ...registry, dummy: dummyPlugin, ...BOSS_PLUGINS };
    this.#config = {
      width,
      height,
      seats: normalizeSeats(seats),
      relay: options.relay ?? false,
      boss: options.boss ?? null,
      ...normalizeMap(options),
      items: options.items ?? false,
      seed: options.seed ?? 1,
    };
    this.#buildState(options.rng ?? createRng(this.#config.seed));
  }

  #assertArena(width, height) {
    // 高度下限放宽到 PREVIEW_ARENA_HEIGHT：场景系统（loadScenario → buildScenarioPlan）
    // 的预览场地 600×220 是引擎自身的合法输入；ARENA_SIZE_MIN 只是选角界面 UI
    // range 输入的下限（picker.js clamp 用），不能当作引擎护栏复用。
    const minHeight = Math.min(ARENA_SIZE_MIN, PREVIEW_ARENA_HEIGHT);
    const minHeightByLabel = { width: ARENA_SIZE_MIN, height: minHeight };
    for (const [label, value] of [['width', width], ['height', height]]) {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new TypeError(`MatchEngine ${label} must be a finite number`);
      }
      if (value < minHeightByLabel[label] || value > ARENA_SIZE_MAX || value % 10 !== 0) {
        throw new TypeError(
          `MatchEngine ${label} must be within ${minHeightByLabel[label]}..${ARENA_SIZE_MAX} in steps of 10, got ${value}`,
        );
      }
    }
  }

  #assertMap({ mapKey, customMap }, width, height) {
    if (!customMap) {
      if (mapKey != null && !MAP_BY_KEY[mapKey]) throw new TypeError(`MatchEngine got unknown mapKey: ${mapKey}`);
      return;
    }
    const errors = validateCustomMap(customMap);
    if (errors.length) throw new TypeError(`MatchEngine got invalid customMap: ${errors.join('; ')}`);
    if (customMap.width !== width || customMap.height !== height) {
      throw new TypeError('MatchEngine customMap must match the arena size');
    }
  }

  #assertSeats(seats, { relay: isRelay = false, boss = null }) {
    if (boss !== null && !BOSS_BY_KEY[boss]) throw new TypeError(`MatchEngine got unknown boss: ${boss}`);
    const minSeats = boss ? SQUAD_SIZE_MIN : MIN_SEATS;
    if (!Array.isArray(seats) || seats.length < minSeats || (!isRelay && seats.length > MAX_SEATS)) {
      throw new TypeError(`MatchEngine seats must contain ${minSeats}..${MAX_SEATS} entries`);
    }
    const errors = isRelay ? validateRelaySeats(seats) : [];
    if (errors.length) throw new TypeError(`MatchEngine got invalid relay seats: ${errors.join('; ')}`);
    for (const seat of seats) {
      if (typeof seat?.roleKey !== 'string' || !ROLE_BY_KEY[seat.roleKey]) {
        throw new TypeError(`MatchEngine seats contain unknown roleKey: ${seat?.roleKey}`);
      }
    }
  }

  /** 以当前配置构建全新对局状态（ready 模式，球体已按座位生成）。 */
  #buildState(rng) {
    const state = createMatchState({
      width: this.#config.width,
      height: this.#config.height,
      mapKey: this.#config.mapKey,
      customMap: this.#config.customMap,
      itemsEnabled: this.#config.items,
      rng,
      plugins: this.#registry,
    });
    this.#ctx = createContext(state, this.#pendingEvents);
    const { seats, relay, boss } = this.#config;
    if (boss) spawnBossMatch(this.#ctx, seats, boss);
    else spawnBalls(this.#ctx, seats, relay);
  }

  /** 按命令校验并执行对局控制；返回 { snapshot, events }。 */
  dispatch(command) {
    const errors = validateCommand(command);
    if (errors.length) {
      throw new TypeError(`invalid command: ${errors.join('; ')}`);
    }
    switch (command.type) {
      case COMMAND_TYPES.CONFIGURE: {
        this.#assertArena(command.width, command.height);
        this.#assertSeats(command.seats, command);
        this.#assertMap(command, command.width, command.height);
        this.#config = {
          ...this.#config,
          width: command.width,
          height: command.height,
          seats: normalizeSeats(command.seats),
          relay: command.relay ?? false,
          boss: command.boss ?? null,
          ...normalizeMap(command),
          items: command.items ?? false,
          seed: command.seed ?? this.#config.seed,
        };
        this.#pendingEvents.length = 0;
        this.#buildState(createRng(this.#config.seed));
        break;
      }
      case COMMAND_TYPES.START: {
        const state = this.#ctx.state;
        if (state.mode !== 'ready') break;
        state.mode = 'running';
        randomLaunch(state);
        this.#ctx.emit('round_start', { ballCount: state.balls.length });
        break;
      }
      case COMMAND_TYPES.PAUSE: {
        const state = this.#ctx.state;
        if (state.mode === 'running') state.mode = 'paused';
        break;
      }
      case COMMAND_TYPES.RESUME: {
        const state = this.#ctx.state;
        if (state.mode === 'paused') state.mode = 'running';
        break;
      }
      case COMMAND_TYPES.RESET: {
        this.#config.seed = command.seed ?? this.#config.seed;
        this.#pendingEvents.length = 0;
        this.#buildState(createRng(this.#config.seed));
        break;
      }
      case COMMAND_TYPES.LOAD_SCENARIO: {
        const plan = buildScenarioPlan(command.scenarioId, command.seed ?? this.#config.seed);
        // 场景计划：预览场地 + 主角/对手座位 + ScriptedRng + 预置 setup（等价基线 demo）
        this.#config = {
          ...this.#config,
          width: plan.width,
          height: plan.height,
          seats: plan.seats,
          relay: false,
          boss: null,
          ...normalizeMap({}),
          items: false,
          seed: plan.seed,
        };
        this.#pendingEvents.length = 0;
        // 摆位/弹射走布局 PRNG，ScriptedRng 零消耗起步专供运行时 roll
        // （等价基线 demos 在已摆位引擎上 setup——脚本 roll 不被出生布局吃掉）
        this.#buildState(createRng(plan.seed));
        this.#ctx.state.rng = createScriptedRng(plan.rngScript, plan.seed);
        if (plan.setup) {
          plan.setup(this.#ctx);
        }
        if (plan.initialTick) {
          this.#ctx.state.tick = plan.initialTick;
        }
        this.#ctx.state.mode = 'running';
        this.#ctx.emit('round_start', { ballCount: plan.seats.length });
        break;
      }
      case COMMAND_TYPES.STEP: {
        const ticks = command.ticks ?? 1;
        for (let i = 0; i < ticks; i++) {
          if (this.#ctx.state.mode !== 'running') break;
          this.#advance();
        }
        break;
      }
      default:
        break;
    }
    return { snapshot: this.snapshot(), events: this.drainEvents() };
  }

  #advance() {
    const { state } = this.#ctx;
    while (state.cues?.[0]?.tick === state.tick) applyCue(this.#ctx, state.cues.shift());
    stepOnce(this.#ctx);
  }

  /** 推进固定步（120Hz）；已终局则提前停止。返回 { snapshot, events }。 */
  step(ticks = 1) {
    if (!Number.isInteger(ticks) || ticks <= 0) {
      throw new TypeError(`MatchEngine.step(ticks) expects a positive integer, got ${ticks}`);
    }
    for (let i = 0; i < ticks; i++) {
      if (this.#ctx.state.mode !== 'running') break;
      this.#advance();
    }
    return { snapshot: this.snapshot(), events: this.drainEvents() };
  }

  /** 构建并校验冻结快照（100% 通过 assertSerializableSnapshot）。 */
  snapshot() {
    const { state } = this.#ctx;
    const snapshot = createSnapshot({
      tick: state.tick,
      elapsed: state.tick / TICK_HZ,
      width: state.width,
      height: state.height,
      mapKey: state.mapKey,
      customMap: state.customMap,
      mode: state.mode,
      winnerFactionId: state.winnerFactionId,
      winnerBallId: state.winnerBallId,
      balls: state.balls.filter((ball) => isOnStage(ball, state.tick)).map((ball) => buildBallSnapshot(this.#ctx, ball)),
      reserves: state.reserves.map((seat) => ({ ...seat })),
      lineup: state.lineup.map((seat) => ({ ...seat })),
      entities: buildEntityCollections(this.#ctx),
    });
    const errors = validateSnapshot(snapshot);
    if (errors.length) {
      throw new TypeError(`snapshot contract violation: ${errors.join('; ')}`);
    }
    assertSerializableSnapshot(snapshot);
    return Object.freeze(snapshot);
  }

  /** 一次性取走全部待发事件。 */
  drainEvents() {
    return this.#pendingEvents.splice(0, this.#pendingEvents.length);
  }

  /** 导出可 JSON 序列化的完整对局状态（含 RNG 内态，供逐字节续跑）。 */
  exportState() {
    const { state } = this.#ctx;
    return {
      formatVersion: EXPORT_FORMAT_VERSION,
      tick: state.tick,
      mode: state.mode,
      width: state.width,
      height: state.height,
      mapKey: state.mapKey,
      customMap: state.customMap,
      itemsEnabled: state.itemsEnabled,
      nextItemTick: state.nextItemTick,
      winnerFactionId: state.winnerFactionId,
      winnerBallId: state.winnerBallId,
      isDraw: state.isDraw,
      nextBallId: state.nextBallId,
      nextEid: state.nextEid,
      rngState: structuredClone(state.rng.getState()),
      balls: structuredClone(state.balls),
      reserves: structuredClone(state.reserves),
      lineup: structuredClone(state.lineup),
      entities: structuredClone(state.entities),
      transfers: structuredClone(state.transfers),
      ...(state.cues ? { cues: structuredClone(state.cues) } : {}),
    };
  }

  /** 导入对局状态（JSON 往返后逐字节等价续跑）。 */
  importState(saved) {
    if (saved == null || typeof saved !== 'object' || Array.isArray(saved)) {
      throw new TypeError('importState expects a plain state object');
    }
    if (saved.formatVersion !== EXPORT_FORMAT_VERSION) {
      throw new TypeError(`importState: unsupported formatVersion ${saved.formatVersion}`);
    }
    const { state } = this.#ctx;
    state.cues = structuredClone(saved.cues);
    state.tick = saved.tick;
    state.mode = MATCH_MODES.includes(saved.mode) ? saved.mode : 'ready';
    state.width = saved.width;
    state.height = saved.height;
    const map = normalizeMap(saved);
    const { terrain, outline } = resolveArena({ ...map, width: saved.width, height: saved.height });
    Object.assign(state, map, { terrain, edges: edgesOf(outline) });
    state.itemsEnabled = saved.itemsEnabled;
    state.nextItemTick = saved.nextItemTick;
    this.#config = {
      ...this.#config,
      width: saved.width,
      height: saved.height,
      ...map,
      items: saved.itemsEnabled,
    };
    state.winnerFactionId = saved.winnerFactionId ?? null;
    state.winnerBallId = saved.winnerBallId ?? null;
    state.isDraw = Boolean(saved.isDraw);
    state.nextBallId = saved.nextBallId;
    state.nextEid = saved.nextEid;
    state.balls = structuredClone(saved.balls);
    state.reserves = structuredClone(saved.reserves ?? []);
    state.lineup = structuredClone(saved.lineup ?? []);
    state.entities = structuredClone(saved.entities);
    state.transfers = structuredClone(saved.transfers ?? []);
    state.rng.setState(structuredClone(saved.rngState));
  }

  /** 当前配置摘要（只读）。 */
  get config() {
    return Object.freeze({
      ...this.#config,
      seats: this.#config.seats.map((seat) => Object.freeze({ ...seat })),
    });
  }

  /** 检查自制地图能不能正常开打；没有问题返回 null，否则返回 { message, x?, y? }。 */
  static inspectMap(customMap) {
    const { width, height } = customMap;
    const { terrain, outline } = resolveArena({ customMap, width, height });
    return inspectArena({ width, height, terrain, edges: edgesOf(outline) });
  }

  /** 便捷构造：场景引擎（预置站位/冷却/实体 + ScriptedRng；等价基线 demo 工厂）。 */
  static createScenarioEngine(scenarioId, opts = {}) {
    const seed = opts.seed ?? 1;
    const engine = new MatchEngine({ seed, ...opts });
    const { events } = engine.dispatch({ type: COMMAND_TYPES.LOAD_SCENARIO, scenarioId, seed });
    engine.#pendingEvents.push(...events);
    return engine;
  }
}
