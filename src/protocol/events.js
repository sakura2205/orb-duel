// 事件流协议契约（Stage 2.0 冻结契约）。
// 引擎每个固定步追加不可变语义事件，客户端的音频、震屏、VFX 与角色视觉钩子只消费本契约。
// 事件名一律为全小写 snake_case（红线约束）；payload 一律为纯数值 / 枚举 / ID / 布尔，
// 严禁任何中文展示文案（展示串由客户端角色模块按 telemetry 拼装）。
// 覆盖：12 个生命周期与基础战斗事件 + 原 13 角色 30 个事件 + 扩展 12 角色 26 个事件。

/**
 * 全部事件类型（key 为大写蛇形常量名，值为全小写 snake_case 事件名，frozen）。
 * 生命周期与基础战斗事件见架构文档 6.1；角色事件见 6.2。
 */
export const EVENT_TYPES = Object.freeze({
  // 生命周期与基础战斗
  ROUND_START: 'round_start',
  WALL_BOUNCE: 'wall_bounce',
  COLLISION_CHIP: 'collision_chip',
  DAMAGE: 'damage',
  HEAL: 'heal',
  SHIELD_BLOCK: 'shield_block',
  SHIELD_BREAK: 'shield_break',
  TRAIL_RESET: 'trail_reset',
  BALL_ELIMINATED: 'ball_eliminated',
  BALL_ENTERED: 'ball_entered',
  MATCH_ENDED: 'match_ended',
  INVULNERABLE_DEFLECT: 'invulnerable_deflect',
  DEPLOYABLE_DESTROYED: 'deployable_destroyed',

  // 原 13 角色
  SWORD_SLASH: 'sword_slash',
  SWORD_TIER_UP: 'sword_tier_up',
  VAMPIRE_BITE: 'vampire_bite',
  VAMPIRE_DRAIN: 'vampire_drain',
  PORTAL_OPEN: 'portal_open',
  PORTAL_WARP: 'portal_warp',
  PORTAL_RESONATE: 'portal_resonate',
  SHIELD_BASH: 'shield_bash',
  GARDEN_SEED: 'garden_seed',
  GARDEN_BLOOM: 'garden_bloom',
  GARDEN_THORN_HIT: 'garden_thorn_hit',
  FROST_LANCE: 'frost_lance',
  FROST_CHILL: 'frost_chill',
  FROST_FREEZE: 'frost_freeze',
  FROST_SHATTER: 'frost_shatter',
  LIGHTNING_STRIKE: 'lightning_strike',
  LIGHTNING_SPARK_TRANSFER: 'lightning_spark_transfer',
  LIGHTNING_SPARK_DETONATE: 'lightning_spark_detonate',
  CHARM_CAST: 'charm_cast',
  CHARM_HEARTBREAK: 'charm_heartbreak',
  CHARM_TRAP_TRIGGER: 'charm_trap_trigger',
  GRAVITY_WELL_SPAWN: 'gravity_well_spawn',
  GRAVITY_WELL_COLLAPSE: 'gravity_well_collapse',
  WIND_GUST_BURST: 'wind_gust_burst',
  ROCK_DROP: 'rock_drop',
  ROCK_IMPACT: 'rock_impact',
  ROCK_AFTERSHOCK: 'rock_aftershock',
  MAGNET_LAUNCH: 'magnet_launch',
  MAGNET_LOCK: 'magnet_lock',
  TIME_MARK: 'time_mark',
  TIME_REWIND: 'time_rewind',

  // 扩展 12 角色
  EMBER_LOOP_DETONATE: 'ember_loop_detonate',
  HIVE_SPAWN: 'hive_spawn',
  HIVE_STING: 'hive_sting',
  MIRROR_SUMMON: 'mirror_summon',
  MIRROR_SWAP: 'mirror_swap',
  MIRROR_SHATTER: 'mirror_shatter',
  DICE_ROLL: 'dice_roll',
  DICE_JACKPOT: 'dice_jackpot',
  PLAGUE_INFECT: 'plague_infect',
  PLAGUE_MUTATE: 'plague_mutate',
  TIDE_WAVE: 'tide_wave',
  PUPPET_LINK: 'puppet_link',
  PUPPET_TRANSFER: 'puppet_transfer',
  PUPPET_SNAP: 'puppet_snap',
  SPLIT_DIVIDE: 'split_divide',
  SPLIT_SHOOT: 'split_shoot',
  SPLIT_MERGE: 'split_merge',
  SPLIT_SUCCEED: 'split_succeed',
  RAGE_CHARGE: 'rage_charge',
  RAGE_SLASH: 'rage_slash',
  RAGE_UNDYING: 'rage_undying',
  BREW_THROW: 'brew_throw',
  BREW_MIX: 'brew_mix',
  BUILDER_WALL_PLACE: 'builder_wall_place',
  BUILDER_WALL_SHATTER: 'builder_wall_shatter',
  BUILDER_SIEGE_DETONATE: 'builder_siege_detonate',
  HUNTER_HUNT: 'hunter_hunt',
  AMBER_CRYSTAL: 'amber_crystal',
  STITCH_NEEDLE: 'stitch_needle',
  GLADIATOR_THROW: 'gladiator_throw',
  PARASITE_INFEST: 'parasite_infest',
  ORIGAMI_FOLD: 'origami_fold',
  BOMBER_BOMB: 'bomber_bomb',
  CHEST_TRIGGER: 'chest_trigger',
  BUBBLE_POP: 'bubble_pop',
  MIMIC_COPY: 'mimic_copy',
  REFEREE_WHISTLE: 'referee_whistle',
  ANGLER_HOOK: 'angler_hook',
  SHADE_SHADOW: 'shade_shadow',
  LUX_LASER: 'lux_laser',
  TETRO_DROP: 'tetro_drop',
  SWEEPER_MINE: 'sweeper_mine',
  FIREWORK_BURST: 'firework_burst',
  SNAKE_BODY: 'snake_body',
  CUE_SHOT: 'cue_shot',
  PAINT_SPLAT: 'paint_splat',
  CHEF_COOK: 'chef_cook',
  DRUM_BEAT: 'drum_beat',
  SNOW_ROLL: 'snow_roll',
  WEATHER_SHIFT: 'weather_shift',
  TRAIN_RUN: 'train_run',
  CAT_MOOD: 'cat_mood',
  DOLL_SPLIT: 'doll_split',
  FROG_LEAP: 'frog_leap',
  SPIDER_WEB: 'spider_web',
  VOLCANO_ERUPT: 'volcano_erupt',
  GHOST_PHASE: 'ghost_phase',
  GHOST_WISP: 'ghost_wisp',

  // 通用渲染 / 音效辅助事件
  WIND_WALL_SLAM: 'wind_wall_slam',
  MAGNET_TURNAROUND: 'magnet_turnaround',
  MAGNET_CATCH: 'magnet_catch',
  TIME_TICK: 'time_tick',
  DICE_VOLLEY: 'dice_volley',
  SKILL_HIT: 'skill_hit',
  AREA_BLAST: 'area_blast',

  // 随机道具
  ITEM_PICKUP: 'item_pickup',

  // 地形
  TERRAIN_WARP: 'terrain_warp',
});

/**
 * 事件 payload 字段契约：事件名 → { 字段名: 类型标注 }（frozen）。
 * 类型标注为 'number' | 'string' | 'boolean' | 'array' | 'null'，
 * 可空字段用联合数组（如 ['number', 'null']）。所有事件都要求 tick（number）。
 */
export const EVENT_PAYLOAD_FIELDS = Object.freeze({
  // 生命周期与基础战斗
  round_start: Object.freeze({ tick: 'number', ballCount: 'number' }),
  wall_bounce: Object.freeze({ tick: 'number', ballId: 'number', roleKey: 'string', stacks: 'number', hitBarrier: 'boolean', x: 'number', y: 'number', normalX: 'number', normalY: 'number' }),
  collision_chip: Object.freeze({ tick: 'number', aId: 'number', bId: 'number', x: 'number', y: 'number', damage: 'number' }),
  damage: Object.freeze({
    tick: 'number',
    sourceId: ['number', 'null'],
    targetId: 'number',
    amount: 'number',
    rawAmount: 'number',
    kind: 'string',
    x: 'number',
    y: 'number',
    sourceRoleKey: ['string', 'null'],
  }),
  heal: Object.freeze({ tick: 'number', ballId: 'number', amount: 'number', x: 'number', y: 'number', sourceKind: 'string' }),
  shield_block: Object.freeze({
    tick: 'number',
    targetId: 'number',
    sourceId: ['number', 'null'],
    absorbed: 'number',
    parried: 'number',
    remaining: 'number',
    x: 'number',
    y: 'number',
  }),
  shield_break: Object.freeze({
    tick: 'number',
    targetId: 'number',
    sourceId: ['number', 'null'],
    targetX: 'number',
    targetY: 'number',
    counterDamage: 'number',
    x: 'number',
    y: 'number',
  }),
  trail_reset: Object.freeze({ tick: 'number', ballId: 'number', reason: 'string' }),
  ball_eliminated: Object.freeze({ tick: 'number', ballId: 'number', killerId: ['number', 'null'], factionId: 'string', x: 'number', y: 'number' }),
  ball_entered: Object.freeze({ tick: 'number', ballId: 'number', factionId: 'string', x: 'number', y: 'number' }),
  match_ended: Object.freeze({
    tick: 'number',
    winnerFactionId: ['string', 'null'],
    winnerBallId: ['number', 'null'],
    isDraw: 'boolean',
  }),
  invulnerable_deflect: Object.freeze({ tick: 'number', targetId: 'number', sourceId: ['number', 'null'], x: 'number', y: 'number' }),
  deployable_destroyed: Object.freeze({
    tick: 'number',
    eid: 'number',
    entityKind: 'string',
    ownerId: ['number', 'null'],
    destroyerId: ['number', 'null'],
    x: 'number',
    y: 'number',
  }),

  // 原 13 角色
  sword_slash: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', angle: 'number', stacks: 'number', armorBreak: 'boolean', damage: 'number', tier: 'number', x: 'number', y: 'number' }),
  sword_tier_up: Object.freeze({ tick: 'number', ballId: 'number', tier: 'number', stacks: 'number' }),
  vampire_bite: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', durationTicks: 'number' }),
  vampire_drain: Object.freeze({ tick: 'number', sourceId: 'number', targetId: 'number', amount: 'number', reserveBalance: 'number', isInitial: 'boolean', x: 'number', y: 'number' }),
  portal_open: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number', x: 'number', y: 'number' }),
  portal_warp: Object.freeze({ tick: 'number', ballId: 'number', fromEid: 'number', toEid: 'number', fromX: 'number', fromY: 'number', toX: 'number', toY: 'number' }),
  portal_resonate: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number', bonusDamage: 'number' }),
  shield_bash: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', angle: 'number', cost: 'number', damage: 'number', x: 'number', y: 'number' }),
  garden_seed: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number', x: 'number', y: 'number' }),
  garden_bloom: Object.freeze({ x: 'number', y: 'number', tick: 'number', ballId: 'number', eid: 'number', radius: 'number', damage: 'number', heal: 'number' }),
  garden_thorn_hit: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', eid: 'number', bloomed: 'boolean', damage: 'number', heal: 'number', x: 'number', y: 'number' }),
  frost_lance: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number', x: 'number', y: 'number' }),
  frost_chill: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', stacks: 'number', x: 'number', y: 'number' }),
  frost_freeze: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', durationTicks: 'number', chillStacksCleared: 'number' }),
  frost_shatter: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', damage: 'number', fracturedBonus: 'boolean', lowHpBonus: 'number' }),
  lightning_strike: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', damage: 'number', shieldRatioDamage: 'number', hops: 'array', seed: 'number' }),
  lightning_spark_transfer: Object.freeze({ tick: 'number', fromBallId: 'number', toBallId: 'number', detonateAtTick: 'number' }),
  lightning_spark_detonate: Object.freeze({ ownerId: 'number', tick: 'number', ballId: 'number', damage: 'number', wallTriggered: 'boolean', x: 'number', y: 'number' }),
  charm_cast: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', durationTicks: 'number', speedMultiplier: 'number' }),
  charm_heartbreak: Object.freeze({ tick: 'number', sourceId: 'number', targetId: 'number', damage: 'number', shieldRatioDamage: 'number' }),
  charm_trap_trigger: Object.freeze({ tick: 'number', targetId: 'number', eid: 'number', durationTicks: 'number' }),
  gravity_well_spawn: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number', x: 'number', y: 'number', pullRadius: 'number' }),
  gravity_well_collapse: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number', x: 'number', y: 'number', damage: 'number', coreBonus: 'number' }),
  wind_gust_burst: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number', fromWake: 'boolean', x: 'number', y: 'number', speedMultiplier: 'number', primaryDamage: 'number' }),
  rock_drop: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number', x: 'number', y: 'number', impactDelayTicks: 'number' }),
  rock_impact: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number', x: 'number', y: 'number', innerDamage: 'number', outerDamage: 'number' }),
  rock_aftershock: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', damage: 'number' }),
  magnet_launch: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number', targetId: 'number', outboundDamage: 'number', returnDamage: 'number' }),
  magnet_lock: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', cooldownReductionTicks: 'number' }),
  time_mark: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', delayTicks: 'number' }),
  time_rewind: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', fromX: 'number', fromY: 'number', toX: 'number', toY: 'number', damage: 'number', selfHeal: 'number', extraDamage: 'number' }),

  // 扩展 12 角色
  ember_loop_detonate: Object.freeze({ tick: 'number', ballId: 'number', damage: 'number', affectedIds: 'array', polygon: 'array', x: 'number', y: 'number' }),
  hive_spawn: Object.freeze({ tick: 'number', ballId: 'number', beeEids: 'array' }),
  hive_sting: Object.freeze({ tick: 'number', beeEid: 'number', targetId: 'number', damage: 'number' }),
  mirror_summon: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number', durationTicks: 'number', mimicRoleKey: ['string', 'null'], targetId: ['number', 'null'] }),
  mirror_swap: Object.freeze({ tick: 'number', ballId: 'number', fromX: 'number', fromY: 'number', toX: 'number', toY: 'number', damageReductionRatio: 'number' }),
  mirror_shatter: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number', shardCount: 'number', x: 'number', y: 'number' }),
  dice_roll: Object.freeze({ tick: 'number', ballId: 'number', face: 'number', streak: 'number' }),
  dice_jackpot: Object.freeze({ tick: 'number', ballId: 'number', bonusShield: 'number', coinCount: 'number', damagePerCoin: 'number' }),
  plague_infect: Object.freeze({ tick: 'number', sourceId: 'number', targetId: 'number', durationTicks: 'number', damagePerSecond: 'number' }),
  plague_mutate: Object.freeze({ targetId: 'number', tick: 'number', sourceId: 'number', infectedCount: 'number', damagePerSecond: 'number' }),
  tide_wave: Object.freeze({ tick: 'number', ballId: 'number', direction: 'number', damage: 'number' }),
  puppet_link: Object.freeze({ tick: 'number', ballId: 'number', aId: 'number', bId: 'number', eid: 'number', durationTicks: 'number', transferRatio: 'number' }),
  puppet_transfer: Object.freeze({ tick: 'number', sourceId: 'number', relayId: 'number', targetId: 'number', transferredDamage: 'number' }),
  puppet_snap: Object.freeze({ tick: 'number', ballId: 'number', aId: 'number', bId: 'number', overstretched: 'boolean', snapDamage: 'number' }),
  split_divide: Object.freeze({ tick: 'number', ballId: 'number', thresholdRatio: 'number', childIds: 'array' }),
  split_shoot: Object.freeze({ tick: 'number', ballId: 'number', x: 'number', y: 'number', missileCount: 'number' }),
  split_merge: Object.freeze({ tick: 'number', ballId: 'number', healedAmount: 'number' }),
  split_succeed: Object.freeze({ tick: 'number', predecessorId: 'number', successorId: 'number' }),
  rage_charge: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', bonusDamage: 'number' }),
  rage_slash: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', x: 'number', y: 'number', angle: 'number', damage: 'number', heal: 'number' }),
  rage_undying: Object.freeze({ tick: 'number', ballId: 'number', hpLeft: 'number', invulnerableTicks: 'number' }),
  brew_throw: Object.freeze({ mixed: 'boolean', tick: 'number', ballId: 'number', eid: 'number', reagentIndex: 'number', x: 'number', y: 'number' }),
  brew_mix: Object.freeze({ tick: 'number', ballId: 'number', aEid: 'number', bEid: 'number', mixKind: 'string', x: 'number', y: 'number' }),
  builder_wall_place: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number', wallCount: 'number' }),
  builder_wall_shatter: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number', splashDamage: 'number', x: 'number', y: 'number' }),
  builder_siege_detonate: Object.freeze({ tick: 'number', ballId: 'number', damage: 'number' }),
  hunter_hunt: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  amber_crystal: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  stitch_needle: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  gladiator_throw: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  parasite_infest: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  origami_fold: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  bomber_bomb: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  chest_trigger: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  bubble_pop: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  mimic_copy: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', roleKey: 'string', x: 'number', y: 'number' }),
  referee_whistle: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', rule: 'string', x: 'number', y: 'number' }),
  angler_hook: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  shade_shadow: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  lux_laser: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  tetro_drop: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  sweeper_mine: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  firework_burst: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  snake_body: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  cue_shot: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  paint_splat: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  chef_cook: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  drum_beat: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  snow_roll: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  weather_shift: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  train_run: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  cat_mood: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  doll_split: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  frog_leap: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  spider_web: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  volcano_erupt: Object.freeze({ tick: 'number', ballId: 'number', action: 'string', x: 'number', y: 'number' }),
  ghost_phase: Object.freeze({ tick: 'number', ballId: 'number', durationTicks: 'number' }),
  ghost_wisp: Object.freeze({ tick: 'number', ballId: 'number', targetId: 'number', damage: 'number' }),

  // 通用渲染 / 音效辅助事件
  wind_wall_slam: Object.freeze({ tick: 'number', ballId: 'number', ownerId: 'number', x: 'number', y: 'number', normalX: 'number', normalY: 'number', damage: 'number', isPrimary: 'boolean' }),
  magnet_turnaround: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number' }),
  magnet_catch: Object.freeze({ tick: 'number', ballId: 'number', eid: 'number' }),
  time_tick: Object.freeze({ tick: 'number', ballId: 'number', remainingTicks: 'number' }),
  dice_volley: Object.freeze({ tick: 'number', ballId: 'number', round: 'number' }),
  skill_hit: Object.freeze({ tick: 'number', sourceId: 'number', targetId: 'number', kind: 'string', x: 'number', y: 'number' }),
  item_pickup: Object.freeze({ tick: 'number', ballId: 'number', item: 'string', x: 'number', y: 'number' }),
  terrain_warp: Object.freeze({ tick: 'number', ballId: 'number', fromX: 'number', fromY: 'number', toX: 'number', toY: 'number' }),
  area_blast: Object.freeze({ tick: 'number', ownerId: ['number', 'null'], roleKey: 'string', x: 'number', y: 'number', radius: 'number', variant: 'string', durationTicks: 'number', impactPower: 'number' }),
});

/**
 * 可摧毁场地实体种类（frozen），供 deployable_destroyed.entityKind 与
 * entities 集合的 kind 字段共用（阶段 2.1 引擎与客户端双线严格共用）。
 */
export const DEPLOYABLE_ENTITY_KINDS = Object.freeze(['portal', 'thorn', 'bee', 'wall', 'mirror']);

/**
 * 伤害通道 kind 枚举（frozen，48 项，覆盖全 27 角色与体碰通道），
 * 供 damage.kind / area_blast 变体归因与客户端音效/震屏分级使用。
 */
export const DAMAGE_KINDS = Object.freeze([
  'contact',
  'sword_slash',
  'sword_wave',
  'vampire_drain',
  'portal_beam',
  'shield_bash',
  'shield_counter',
  'garden_thorn',
  'frost_shatter',
  'lightning_strike',
  'lightning_spark',
  'charm_heartbreak',
  'gravity_collapse',
  'wind_gust',
  'wind_slam',
  'rock_impact',
  'rock_aftershock',
  'magnet_outbound',
  'magnet_return',
  'time_rewind',
  'ember_burn',
  'ember_loop',
  'hive_sting',
  'mirror_mimic',
  'mirror_shard',
  'dice_self',
  'dice_shot',
  'dice_steal',
  'dice_bomb',
  'dice_coin',
  'plague_tick',
  'tide_wave',
  'puppet_transfer',
  'puppet_snap',
  'split_cell',
  'split_orb',
  'rage_strike',
  'brew_splash',
  'brew_mix',
  'builder_wall',
  'builder_shatter',
  'builder_siege',
  'ghost_phase',
  'ghost_wisp',
  'hunter_bite',
  'hunter_bleed',
  'amber_shatter',
  'amber_shot',
  'stitch_needle',
  'stitch_thread',
  'gladiator_throw',
  'gladiator_slam',
  'gladiator_crash',
  'parasite_burst',
  'parasite_larva',
  'origami_crush',
  'origami_tear',
  'bomber_blast',
  'chest_bite',
  'bubble_pop',
  'mimic_skill',
  'referee_red',
  'angler_yank',
  'angler_puffer',
  'angler_boot',
  'shade_backstab',
  'shade_step',
  'lux_laser',
  'tetro_block',
  'sweeper_mine',
  'firework_spark',
  'firework_dud',
  'snake_body',
  'cue_ball',
  'paint_splat',
  'paint_dry',
  'chef_flame',
  'chef_boom',
  'drum_wave',
  'snow_smash',
  'weather_bolt',
  'weather_hail',
  'weather_leaf',
  'weather_ram',
  'train_car',
  'cat_scratch',
  'cat_shard',
  'doll_shell',
  'doll_mini',
  'frog_splash',
  'spider_silk',
  'spider_net',
  'terrain_lava',
  'volcano_bomb',
  'volcano_lava',
  'volcano_stream',
]);

/** 基础事件工厂：校验类型与 payload 后返回冻结的 plain object。 */
export function createEvent(type, payload = {}) {
  const errors = validateEvent({ type, ...payload });
  if (errors.length) throw new TypeError(`invalid ${String(type)} event: ${errors.join('; ')}`);
  return Object.freeze({ type, ...payload });
}

/** 每个事件类型的具名工厂映射：事件名 → (payload) => 冻结事件对象（frozen）。 */
export const EVENT_FACTORIES = Object.freeze(
  Object.fromEntries(
    Object.values(EVENT_TYPES).map((type) => [type, (payload) => createEvent(type, payload)]),
  ),
);

const FIELD_TYPE_CHECKS = {
  number: (value) => typeof value === 'number' && Number.isFinite(value),
  string: (value) => typeof value === 'string',
  boolean: (value) => typeof value === 'boolean',
  array: (value) => Array.isArray(value),
  null: (value) => value === null,
};

/**
 * 校验事件对象：type 必须在 EVENT_TYPES 中、payload 必须满足 EVENT_PAYLOAD_FIELDS。
 * @param {object} event 形如 { type, ...payload } 的事件对象。
 * @returns {string[]} 违规描述数组，空数组表示通过。
 */
export function validateEvent(event) {
  if (event == null || typeof event !== 'object' || Array.isArray(event)) {
    return [`event must be a plain object, got ${event === null ? 'null' : typeof event}`];
  }
  const { type, ...payload } = event;
  if (typeof type !== 'string') return ['event.type must be a string'];
  const fieldSpec = EVENT_PAYLOAD_FIELDS[type];
  if (!fieldSpec) {
    return [`event.type "${type}" is not a known event (must be one of EVENT_TYPES values)`];
  }
  const errors = [];
  for (const [field, typeSpec] of Object.entries(fieldSpec)) {
    const allowed = Array.isArray(typeSpec) ? typeSpec : [typeSpec];
    const value = payload[field];
    if (value === undefined) {
      errors.push(`missing field "${field}"`);
      continue;
    }
    if (!allowed.some((kind) => FIELD_TYPE_CHECKS[kind](value))) {
      errors.push(`field "${field}" must be ${allowed.join('|')}, got ${describeValue(value)}`);
    }
  }
  const knownFields = Object.keys(fieldSpec);
  const unknownKeys = Object.keys(payload).filter((key) => !knownFields.includes(key));
  for (const key of unknownKeys) errors.push(`unknown field "${key}" for ${type}`);
  return errors;
}

/** 校验失败时抛出 TypeError。 */
export function assertValidEvent(event) {
  const errors = validateEvent(event);
  if (errors.length) throw new TypeError(`invalid event: ${errors.join('; ')}`);
}

function describeValue(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}
