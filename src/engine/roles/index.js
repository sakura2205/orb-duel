// 角色插件注册表（阶段 2.1 引擎内核）。
// 聚合全部 27 角色插件：注册前逐个通过 validateEngineRolePlugin、校验 roleKey 一致性
// 与 catalog 完整性（缺一即抛）。同时聚合「模块级全局阶段」调度表
//（getGlobalPhases）：魅惑/火花/吸血结算、冻结倒计时、风环推进、傀儡牵线结算——
// 这些是引擎级子系统（等价基线 step() 内联调用），先于/穿插于插件 per-ball 相位执行。
import { validateEngineRolePlugin } from '../../protocol/role-plugin.js';
import { ROLE_CATALOG } from '../../config/catalog.js';

import { swordPlugin } from './sword.js';
import { vampirePlugin, processDrains } from './vampire.js';
import { shieldPlugin } from './shield.js';
import { portalPlugin } from './portal.js';
import { gardenPlugin } from './garden.js';
import { frostPlugin, processFrozen } from './frost.js';
import { lightningPlugin, processSparks } from './lightning.js';
import { charmPlugin, processCharms } from './charm.js';
import { gravityPlugin } from './gravity.js';
import { windPlugin, processGusts } from './wind.js';
import { rockPlugin, advanceBoulders } from './rock.js';
import { magnetPlugin } from './magnet.js';
import { timePlugin } from './time.js';
import { emberPlugin } from './ember.js';
import { hivePlugin } from './hive.js';
import { mirrorPlugin } from './mirror.js';
import { dicePlugin } from './dice.js';
import { plaguePlugin } from './plague.js';
import { tidePlugin } from './tide.js';
import { puppetPlugin, processThreads } from './puppet.js';
import { splitPlugin } from './split.js';
import { ragePlugin } from './rage.js';
import { brewPlugin } from './brew.js';
import { builderPlugin } from './builder.js';
import { hunterPlugin } from './hunter.js';
import { amberPlugin } from './amber.js';
import { stitchPlugin } from './stitch.js';
import { gladiatorPlugin } from './gladiator.js';
import { parasitePlugin } from './parasite.js';
import { origamiPlugin } from './origami.js';
import { bomberPlugin } from './bomber.js';
import { chestPlugin } from './chest.js';
import { bubblePlugin } from './bubble.js';
import { mimicPlugin } from './mimic.js';
import { refereePlugin } from './referee.js';
import { anglerPlugin } from './angler.js';
import { shadePlugin } from './shade.js';
import { luxPlugin } from './lux.js';
import { tetroPlugin } from './tetro.js';
import { sweeperPlugin } from './sweeper.js';
import { fireworkPlugin } from './firework.js';
import { snakePlugin } from './snake.js';
import { cuePlugin } from './cue.js';
import { paintPlugin } from './paint.js';
import { chefPlugin } from './chef.js';
import { drumPlugin } from './drum.js';
import { snowPlugin } from './snow.js';
import { weatherPlugin } from './weather.js';
import { trainPlugin } from './train.js';
import { catPlugin } from './cat.js';
import { dollPlugin } from './doll.js';
import { frogPlugin } from './frog.js';
import { spiderPlugin } from './spider.js';
import { ghostPlugin } from './ghost.js';

const REGISTRY_ENTRIES = [
  ['sword', swordPlugin],
  ['vampire', vampirePlugin],
  ['shield', shieldPlugin],
  ['portal', portalPlugin],
  ['garden', gardenPlugin],
  ['frost', frostPlugin],
  ['lightning', lightningPlugin],
  ['charm', charmPlugin],
  ['gravity', gravityPlugin],
  ['wind', windPlugin],
  ['rock', rockPlugin],
  ['magnet', magnetPlugin],
  ['time', timePlugin],
  ['ember', emberPlugin],
  ['hive', hivePlugin],
  ['mirror', mirrorPlugin],
  ['dice', dicePlugin],
  ['plague', plaguePlugin],
  ['tide', tidePlugin],
  ['puppet', puppetPlugin],
  ['split', splitPlugin],
  ['rage', ragePlugin],
  ['brew', brewPlugin],
  ['builder', builderPlugin],
  ['ghost', ghostPlugin],
  ['hunter', hunterPlugin],
  ['amber', amberPlugin],
  ['stitch', stitchPlugin],
  ['gladiator', gladiatorPlugin],
  ['parasite', parasitePlugin],
  ['origami', origamiPlugin],
  ['bomber', bomberPlugin],
  ['chest', chestPlugin],
  ['bubble', bubblePlugin],
  ['mimic', mimicPlugin],
  ['referee', refereePlugin],
  ['angler', anglerPlugin],
  ['shade', shadePlugin],
  ['lux', luxPlugin],
  ['tetro', tetroPlugin],
  ['sweeper', sweeperPlugin],
  ['firework', fireworkPlugin],
  ['snake', snakePlugin],
  ['cue', cuePlugin],
  ['paint', paintPlugin],
  ['chef', chefPlugin],
  ['drum', drumPlugin],
  ['snow', snowPlugin],
  ['weather', weatherPlugin],
  ['train', trainPlugin],
  ['cat', catPlugin],
  ['doll', dollPlugin],
  ['frog', frogPlugin],
  ['spider', spiderPlugin],
];

/** 模块级全局阶段表（order 升序；与 pipeline/step.js 的内置管线统一排序）。 */
const GLOBAL_PHASES = [
  { order: 10, run: processCharms },
  { order: 20, run: processSparks },
  { order: 30, run: processDrains },
  { order: 60, run: processFrozen },
  { order: 91, run: processGusts },
  { order: 101, run: advanceBoulders },
  { order: 250, run: processThreads },
].filter((phase) => typeof phase.run === 'function');

const errors = [];
for (const [key, plugin] of REGISTRY_ENTRIES) {
  if (plugin == null) {
    errors.push(`role "${key}" plugin is missing`);
    continue;
  }
  for (const error of validateEngineRolePlugin(plugin)) {
    errors.push(`role "${key}": ${error}`);
  }
  if (plugin.roleKey !== key) {
    errors.push(`role "${key}" plugin declares roleKey "${plugin.roleKey}"`);
  }
}
const knownKeys = new Set(REGISTRY_ENTRIES.map(([key]) => key));
for (const meta of ROLE_CATALOG) {
  if (!knownKeys.has(meta.key)) errors.push(`catalog role "${meta.key}" has no plugin registered`);
}
if (errors.length) {
  throw new TypeError(`engine role registry invalid: ${errors.join('; ')}`);
}

/** 冻结注册表（key → 插件）。 */
export const ROLE_PLUGINS = Object.freeze(Object.fromEntries(REGISTRY_ENTRIES));

/** 按 roleKey 取插件；未知角色返回 null。 */
export function getRolePlugin(roleKey) {
  return ROLE_PLUGINS[roleKey] ?? null;
}

/** 注册表完整性校验（MatchEngine 注入自定义 registry 时用）。 */
export function validateRegistryCompleteness(registry) {
  const problems = [];
  if (registry == null || typeof registry !== 'object') {
    return ['registry must be a plain object'];
  }
  for (const meta of ROLE_CATALOG) {
    const plugin = registry[meta.key];
    if (plugin == null) {
      problems.push(`missing plugin for "${meta.key}"`);
      continue;
    }
    for (const error of validateEngineRolePlugin(plugin)) {
      problems.push(`"${meta.key}": ${error}`);
    }
  }
  return problems;
}

/** 全局阶段调度表（pipeline/step.js 每步读取）。 */
export function getGlobalPhases() {
  return GLOBAL_PHASES;
}
