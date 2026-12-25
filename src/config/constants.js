// 全局共享常量（Stage 2.0 冻结契约）。
// 每个数值均从 v0.1.0-baseline 原版实现逐项实测提取，来源标注在各常量上方：
// - src/core/state.js …… R、dt、默认场地
// - src/core/collisions.js …… 基准速度、碰撞锁定窗口（0.36 秒）
// - src/core/step.js …… 终局哨延迟
// - index.html …… 播放倍速按钮、场地宽高范围、2～8 座位
// 本层禁止出现视觉派生色（归前端 palette 层）与任何展示文案拼装。

/** 球体半径（原版 state.js 的 R）。 */
export const BALL_RADIUS = 28;

/** 基准移动速度：出生随机弹射、碰撞分离、魅惑追逐重定向均使用该速度（原版为字面量 320）。 */
export const BASE_SPEED = 320;

/** 固定步长频率（Hz），tick 是唯一权威模拟时钟。 */
export const TICK_HZ = 120;

/** 每个 tick 的模拟时长（秒），即原版 state.js 的 dt。 */
export const DT = 1 / 120;

/**
 * 碰撞/分离后的再接触锁定窗口（tick 数）。
 * 原版实现以秒为单位：`lock.set(b, elapsed + 0.36)`（collisions.js / damage.js 的 free()），
 * 0.36 秒 ≈ 43.2 tick，契约取整为 44（即 tick 差达到 44 后锁定必然解除）。
 */
export const COLLISION_LOCK_TICKS = 44;

/**
 * 壁垒格挡窗口（tick 数）。
 * 原版实现以秒为单位：`elapsed - guardAt < 0.36` 时首次格挡触发减免（damage.js），
 * 换算为 tick 差 < 44。
 */
export const SHIELD_PARRY_TICKS = 44;

/** 存活数不足 2 时进入终局状态后，延迟该秒数结算终局（原版 step.js 的 finish = 0.38）。 */
export const FINISH_DELAY_SEC = 0.38;

/** 最少上场座位数（原版 picker：少于 2 人禁止开战，规则弹窗"支持 2～8 球自由混战"）。 */
export const MIN_SEATS = 2;

/** 最多上场座位数（原版 picker.js 的 seatLimit = 8）。 */
export const MAX_SEATS = 8;

/** 播放倍速滑块的下限、上限与步长。 */
export const PLAYBACK_RATE_MIN = 0.5;
export const PLAYBACK_RATE_MAX = 5;
export const PLAYBACK_RATE_STEP = 0.1;

/** 默认场地逻辑宽度（原版 state.js createGame 的 W）。 */
export const DEFAULT_ARENA_WIDTH = 1000;

/** 默认场地逻辑高度（原版 state.js createGame 的 H）。 */
export const DEFAULT_ARENA_HEIGHT = 520;

/** 选角界面可调场地宽/高下限（原版 index.html range 输入的 min）。 */
export const ARENA_SIZE_MIN = 350;

/** 选角界面可调场地宽/高上限（原版 index.html range 输入的 max）。 */
export const ARENA_SIZE_MAX = 1500;

/** 选角界面场地宽/高调节步长（原版 index.html range 输入的 step）。 */
export const ARENA_SIZE_STEP = 10;

/** 技能演示画布的逻辑场地宽度（原版 render/preview.js beginPreview 的 W = 600）。 */
export const PREVIEW_ARENA_WIDTH = 600;

/** 技能演示画布的逻辑场地高度（原版 render/preview.js beginPreview 的 H = 220）。 */
export const PREVIEW_ARENA_HEIGHT = 220;

/** 单个渲染帧允许累积的最大真实时长（秒），主循环与演示循环均为 Math.min(0.08, delta)。 */
export const FRAME_DELTA_MAX_SEC = 0.08;

/**
 * 对局阶段枚举，数组下标即原版数字 mode：
 * 0 = ready（准备就绪）、1 = running（对战中）、2 = paused（已暂停）、3 = ended（已结束）。
 * 原版数字模式见 ui/hud.js 的状态文案数组与 main.js 的 mode 判断。
 */
export const MATCH_MODES = Object.freeze(['ready', 'running', 'paused', 'ended']);

/**
 * 球体附身状态的通用字段名单（frozen）。快照中 status 一律使用数值 tick/计数，
 * 不再使用原版分散的布尔/时间戳混合表示：
 * - 可空整数字段（integer|null，默认 null）：charmedById（魅惑来源球 id）、
 *   grappleTargetId（本球正在抓取/追逐的目标球 id）、grappledById（正在抓取本球的球 id）。
 * - 非负整数字段（默认 0）：frozenTicks、stasisTicks、charmedTicks、invulnerableTicks、
 *   phasedTicks、chillStacks、sparkTicks、plagueTicks、pushTicks（击退剩余）、
 *   slowTicks（减速剩余）、surfTicks（翻滚/冲浪剩余）、hasteTicks（道具疾速剩余）、
 *   powerTicks（道具强攻剩余）。
 */
export const BALL_STATUS_FIELDS = Object.freeze([
  'frozenTicks',
  'stasisTicks',
  'charmedTicks',
  'charmedById',
  'invulnerableTicks',
  'phasedTicks',
  'chillStacks',
  'sparkTicks',
  'plagueTicks',
  'grappleTargetId',
  'grappledById',
  'pushTicks',
  'slowTicks',
  'surfTicks',
  'hasteTicks',
  'powerTicks',
  'airborneTicks',
]);

/** status 中取值可为 integer|null（默认 null）的字段名单（frozen）。 */
export const NULLABLE_BALL_STATUS_FIELDS = Object.freeze(['charmedById', 'grappleTargetId', 'grappledById']);
