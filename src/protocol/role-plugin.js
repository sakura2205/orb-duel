// 角色插件接口契约（Stage 2.0 冻结契约）。
// 27 个角色在引擎侧与客户端侧各有一个统一插件模块：
// - EngineRolePlugin：src/engine/roles/<roleKey>.js，确定性模拟，严禁 DOM/Canvas/随机数
//   （随机一律走注入的确定性 RNG）。
// - ClientRoleVisualPlugin：src/client/roles/<roleKey>.js，纯展示：把引擎的纯数值 telemetry
//   拼装为展示串（可中文）、以过程化 Canvas 几何绘制角色视觉。严禁改动模拟状态。
// 本文件只声明接口契约与注册校验函数，不包含任何角色实现。
import { ROLE_BY_KEY } from '../config/catalog.js';

/**
 * 引擎侧钩子上下文（由 MatchEngine 构造并注入，插件不得保存跨 tick 引用）。
 *
 * @typedef {object} EngineRoleContext
 * @property {object} state 只读的共享对局状态（宽高、tick、balls、entities 等纯数据）。
 * @property {object} rng 注入的确定性 RNG（mulberry32 / ScriptedRng），唯一随机来源。
 * @property {function} emit 追加一条协议事件（src/protocol/events.js 的 EVENT_TYPES）。
 * @property {function} spawnEntity 登记一条场地实体并返回其 eid。
 * @property {function} destroyEntity 按 eid 移除场地实体。
 * @property {function} applyImpact 以技能伤害通道结算伤害（区别于体碰）。
 */

/**
 * 引擎侧角色插件接口。全部钩子必须实现；无该行为的角色提供空实现。
 * 实现约束：纯确定性（无 Math.random、无 DOM/Canvas、无浏览器全局）、
 * roleState 与 telemetry 必须是可 JSON 序列化的 plain object、
 * 面向敌方/友方的判定一律比较 factionId。
 *
 * @typedef {object} EngineRolePlugin
 * @property {string} roleKey 角色 key（src/config/catalog.js 的 ROLE_CATALOG）。
 * @property {function(object, EngineRoleContext): object} initRoleState
 *   初始化该球的 roleState（plain serializable），在出生阶段调用一次。
 * @property {function(object, EngineRoleContext): void} onTick
 *   每个固定步调用：冷却推进、周期施放、自有实体维护。
 * @property {function(object, object, EngineRoleContext): void} onWallBounce
 *   该球撞墙（场地边界或建筑师墙）后调用：叠层、获盾、火花引爆等触发。
 * @property {function(object, object, EngineRoleContext): void} onBallCollision
 *   该球与敌球接触时调用：先手刀、吸血、盾击、心碎、狂击、火花/瘟疫转移等结算。
 *   剑客先手次序与各角色结算次序由引擎管线保证，插件不得自行重排。
 * @property {function(object, object, EngineRoleContext): (object|void)} onBeforeDamage
 *   目标受技能伤害前的拦截器：镜像换位、狂战不屈、壁垒格挡/削盾、无敌免伤等。
 *   可返回修订后的 hit 对象（纯数据）；返回 undefined 表示不修改。
 * @property {function(object, object, EngineRoleContext): void} onAfterDamage
 *   目标受伤结算后调用：分裂阈值裂变、镜像记忆捕获、傀儡延迟传导（isTransferred 标记
 *   的传导伤害绝不再触发本钩子，防递归）。
 * @property {function(object, EngineRoleContext): void} onEliminated
 *   该球被淘汰时调用：子球接替、自有可摧毁实体清理。
 * @property {function(object, EngineRoleContext): object} getTelemetry
 *   返回语言无关的纯数值 telemetry（结构必须满足 src/protocol/snapshot.js 的
 *   ROLE_TELEMETRY_FIELDS 中该角色的字段契约；kind 恒等于 roleKey）。
 * @property {function(object, EngineRoleContext): void} [onPreMove]
 *   可选：每固定步移动求解前调用（改写速度、施加移动类状态等）。
 * @property {function(object, EngineRoleContext): number} [getSpeedMultiplier]
 *   可选：返回本球本步速度倍率（有限数字；不改变时返回 1）。
 * @property {function(object, object, EngineRoleContext): void} [applyFieldForce]
 *   可选：对本球施加场地力（黑洞牵引、浪头推动、蜂蜜阻滞等）。
 * @property {function(object, object, EngineRoleContext): (object|void)} [resolveBarriers]
 *   可选：移动求解时解析角色自有屏障（墙/门等），可返回修订后的位移结果（纯数据）。
 * @property {function(object, string, EngineRoleContext): void} [onBoundary]
 *   可选：本球触及场地边界时调用（第二参数为边界标识）。
 * @property {function(object, object, EngineRoleContext): boolean} [canCollideWithBall]
 *   可选：碰撞资格判定（如幽灵虚化穿人），返回 false 则本步跳过与该球的碰撞。
 * @property {function(object, EngineRoleContext): void} [onControlEnded]
 *   可选：施加在本球上的控制（魅惑/抓取/击退等）结束时调用。
 * @property {function(object, EngineRoleContext): void} [onDeployablePurge]
 *   可选：本球自有可摧毁实体被批量清除（淘汰/对局重置）时调用。
 * @property {function(object, EngineRoleContext): void} [onPostStep]
 *   可选：本固定步全部结算完成后的收尾钩子。
 * @property {number} [touchPriority]
 *   可选：接触/先手结算优先级（有限数字，数值大者优先结算）。
 * @property {number} [clashPriority]
 *   可选：对撞（clash）结算优先级（有限数字）。
 * @property {number} [tickOrder]
 *   可选：onTick 在同一固定步内的执行排序（有限数字）。
 */

/**
 * 客户端侧角色视觉插件接口。全部必填项必须实现；可选钩子按需提供。
 * 实现约束：只读消费快照与事件（绝不改写模拟状态）、视觉随机走客户端独立 vfxRng、
 * 展示串允许中文，但严禁反向写回引擎。
 *
 * @typedef {object} ClientRoleVisualPlugin
 * @property {string} roleKey 角色 key（src/config/catalog.js 的 ROLE_CATALOG）。
 * @property {function(object): string} formatTelemetry
 *   把该球 telemetry（纯数值）格式化为 HUD / 选角 #demo-state 的展示串（可中文）。
 *   输入即引擎快照的 ball.telemetry，缺省读数按各字段语义展示。
 * @property {function(object, object): void} drawBody
 *   在 L3/L4 绘制该角色球体的标志性视觉（武器、徽记、光环等过程化几何）。
 *   第一个参数为 2D 画布上下文，第二个参数为帧数据 { ball, snapshot, palette, time }。
 * @property {function(object, object): void} [drawUnderlay]
 *   可选：在 L1 绘制该角色的地面区域（火径、蜂蜜、风轨等）。
 * @property {function(object, object): void} [drawEntity]
 *   可选：绘制该角色自有的场地实体（门、墙、蜂巢、药瓶等）。
 * @property {function(object, object): void} [drawForeground]
 *   可选：在前景绘制装饰层（弹壳碎片、灵火尾迹等）。
 * @property {function(object, object): void} [drawOverlay]
 *   可选：在 L5 绘制该角色的状态覆盖层（护盾环、火花光环、牵线张力抖动等）。
 * @property {function(object): string} [formatDemoBadge]
 *   可选：为选角 #demo-state 格式化徽标读数（如 "血库 3/6"、"12 层"）。
 * @property {function(object): boolean} [topPassWhen]
 *   可选：返回该角色本帧是否需要最上层朝向解算（方向性武器/徽记）。
 * @property {object} [portrait]
 *   可选：肖像布局元数据（plain object，字段 scale / offsetX / offsetY 均为有限数字）。
 * @property {boolean} [needsTargetAngle]
 *   可选：该角色的视觉是否依赖最近敌人朝向角（O(1) 朝向解算开关）。
 * @property {object} [audioProfile]
 *   可选：音效特征元数据（plain object 纯值，供客户端音频合成器读取）。
 * @property {object} [palette]
 *   可选：单文件插件自包含配色元数据（plain object，可含 bodyFill / uiText /
 *   innerFace 等纯色值字段），仅供该角色视觉插件本地使用，严禁回流引擎或快照。
 */

/** EngineRolePlugin 必填钩子清单。 */
export const ENGINE_ROLE_PLUGIN_HOOKS = Object.freeze([
  'initRoleState',
  'onTick',
  'onWallBounce',
  'onBallCollision',
  'onBeforeDamage',
  'onAfterDamage',
  'onEliminated',
  'getTelemetry',
]);

/** EngineRolePlugin 合法可选钩子清单（存在时必须是函数）。 */
export const ENGINE_ROLE_PLUGIN_OPTIONAL_HOOKS = Object.freeze([
  'onPreMove',
  'getSpeedMultiplier',
  'applyFieldForce',
  'resolveBarriers',
  'onBoundary',
  'canCollideWithBall',
  'onControlEnded',
  'onDeployablePurge',
  'onPostStep',
]);

/** EngineRolePlugin 合法可选优先级元数据（存在时必须是有限数字）。 */
export const ENGINE_ROLE_PLUGIN_OPTIONAL_PRIORITIES = Object.freeze(['touchPriority', 'clashPriority', 'tickOrder']);

/** ClientRoleVisualPlugin 的必填项清单。 */
export const CLIENT_ROLE_VISUAL_REQUIRED_KEYS = Object.freeze(['roleKey', 'formatTelemetry', 'drawBody']);

/** ClientRoleVisualPlugin 合法可选钩子函数清单（存在时必须是函数）。 */
export const CLIENT_ROLE_VISUAL_OPTIONAL_HOOKS = Object.freeze([
  'drawUnderlay',
  'drawEntity',
  'drawForeground',
  'drawOverlay',
  'formatDemoBadge',
  'topPassWhen',
]);

/** ClientRoleVisualPlugin 合法可选元数据字段清单。 */
export const CLIENT_ROLE_VISUAL_OPTIONAL_METADATA = Object.freeze(['portrait', 'needsTargetAngle', 'audioProfile', 'palette']);

/** ClientRoleVisualPlugin 全部合法可选字段（钩子 + 元数据，frozen）。 */
export const CLIENT_ROLE_VISUAL_OPTIONAL_KEYS = Object.freeze([
  ...CLIENT_ROLE_VISUAL_OPTIONAL_HOOKS,
  ...CLIENT_ROLE_VISUAL_OPTIONAL_METADATA,
]);

/** 校验 plain object（非数组、原型为 Object.prototype 或 null）。 */
function isPlainObject(value) {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * 注册前校验引擎侧角色插件。
 * @param {EngineRolePlugin} plugin 待注册插件。
 * @returns {string[]} 违规描述数组，空数组表示通过。
 */
export function validateEngineRolePlugin(plugin) {
  if (plugin == null || typeof plugin !== 'object' || Array.isArray(plugin)) {
    return [`engine role plugin must be a plain object, got ${plugin === null ? 'null' : typeof plugin}`];
  }
  const errors = [];
  if (typeof plugin.roleKey !== 'string' || plugin.roleKey.length === 0) {
    errors.push('plugin.roleKey must be a non-empty string');
  } else if (!ROLE_BY_KEY[plugin.roleKey]) {
    errors.push(`plugin.roleKey "${plugin.roleKey}" is not a ROLE_CATALOG key`);
  }
  for (const hook of ENGINE_ROLE_PLUGIN_HOOKS) {
    if (typeof plugin[hook] !== 'function') errors.push(`plugin.${hook} must be a function`);
  }
  for (const hook of ENGINE_ROLE_PLUGIN_OPTIONAL_HOOKS) {
    if (plugin[hook] !== undefined && typeof plugin[hook] !== 'function') {
      errors.push(`plugin.${hook} must be a function when provided`);
    }
  }
  for (const priority of ENGINE_ROLE_PLUGIN_OPTIONAL_PRIORITIES) {
    if (plugin[priority] !== undefined && (typeof plugin[priority] !== 'number' || !Number.isFinite(plugin[priority]))) {
      errors.push(`plugin.${priority} must be a finite number when provided`);
    }
  }
  const knownKeys = new Set([
    'roleKey',
    ...ENGINE_ROLE_PLUGIN_HOOKS,
    ...ENGINE_ROLE_PLUGIN_OPTIONAL_HOOKS,
    ...ENGINE_ROLE_PLUGIN_OPTIONAL_PRIORITIES,
  ]);
  for (const key of Object.keys(plugin)) {
    if (!knownKeys.has(key)) errors.push(`unknown engine plugin field "${key}"`);
  }
  return errors;
}

/**
 * 注册前校验客户端侧角色视觉插件。
 * @param {ClientRoleVisualPlugin} plugin 待注册插件。
 * @returns {string[]} 违规描述数组，空数组表示通过。
 */
export function validateClientRoleVisualPlugin(plugin) {
  if (plugin == null || typeof plugin !== 'object' || Array.isArray(plugin)) {
    return [`client role visual plugin must be a plain object, got ${plugin === null ? 'null' : typeof plugin}`];
  }
  const errors = [];
  for (const key of CLIENT_ROLE_VISUAL_REQUIRED_KEYS) {
    const value = plugin[key];
    if (key === 'roleKey') {
      if (typeof value !== 'string' || value.length === 0) errors.push('plugin.roleKey must be a non-empty string');
      else if (!ROLE_BY_KEY[value]) errors.push(`plugin.roleKey "${value}" is not a ROLE_CATALOG key`);
    } else if (typeof value !== 'function') {
      errors.push(`plugin.${key} must be a function`);
    }
  }
  for (const key of CLIENT_ROLE_VISUAL_OPTIONAL_HOOKS) {
    if (plugin[key] !== undefined && typeof plugin[key] !== 'function') {
      errors.push(`plugin.${key} must be a function when provided`);
    }
  }
  if (plugin.needsTargetAngle !== undefined && typeof plugin.needsTargetAngle !== 'boolean') {
    errors.push('plugin.needsTargetAngle must be a boolean when provided');
  }
  if (plugin.portrait !== undefined) {
    if (!isPlainObject(plugin.portrait)) {
      errors.push('plugin.portrait must be a plain object when provided');
    } else {
      const knownPortraitKeys = ['scale', 'offsetX', 'offsetY'];
      for (const key of Object.keys(plugin.portrait)) {
        if (!knownPortraitKeys.includes(key)) errors.push(`unknown portrait field "${key}"`);
      }
      for (const key of knownPortraitKeys) {
        const value = plugin.portrait[key];
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          errors.push(`plugin.portrait.${key} must be a finite number`);
        }
      }
    }
  }
  if (plugin.audioProfile !== undefined && !isPlainObject(plugin.audioProfile)) {
    errors.push('plugin.audioProfile must be a plain object when provided');
  }
  if (plugin.palette !== undefined && !isPlainObject(plugin.palette)) {
    errors.push('plugin.palette must be a plain object when provided');
  }
  const knownKeys = new Set(['roleKey', ...CLIENT_ROLE_VISUAL_REQUIRED_KEYS, ...CLIENT_ROLE_VISUAL_OPTIONAL_KEYS]);
  for (const key of Object.keys(plugin)) {
    if (!knownKeys.has(key)) errors.push(`unknown client visual plugin field "${key}"`);
  }
  return errors;
}
