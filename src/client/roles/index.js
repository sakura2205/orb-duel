import { ROLE_CATALOG } from '../../config/catalog.js';
import { BOSS_VISUAL_PLUGINS } from '../bosses/volcano.js';
import { validateClientRoleVisualPlugin } from '../../protocol/role-plugin.js';

import sword from './sword.js';
import vampire from './vampire.js';
import portal from './portal.js';
import shield from './shield.js';
import garden from './garden.js';
import frost from './frost.js';
import lightning from './lightning.js';
import charm from './charm.js';
import gravity from './gravity.js';
import wind from './wind.js';
import rock from './rock.js';
import magnet from './magnet.js';
import time from './time.js';
import ember from './ember.js';
import hive from './hive.js';
import mirror from './mirror.js';
import dice from './dice.js';
import plague from './plague.js';
import tide from './tide.js';
import puppet from './puppet.js';
import split from './split.js';
import rage from './rage.js';
import brew from './brew.js';
import builder from './builder.js';
import hunter from './hunter.js';
import amber from './amber.js';
import stitch from './stitch.js';
import gladiator from './gladiator.js';
import parasite from './parasite.js';
import origami from './origami.js';
import bomber from './bomber.js';
import chest from './chest.js';
import bubble from './bubble.js';
import mimic from './mimic.js';
import referee from './referee.js';
import angler from './angler.js';
import shade from './shade.js';
import lux from './lux.js';
import tetro from './tetro.js';
import sweeper from './sweeper.js';
import firework from './firework.js';
import snake from './snake.js';
import cue from './cue.js';
import paint from './paint.js';
import chef from './chef.js';
import drum from './drum.js';
import snow from './snow.js';
import weather from './weather.js';
import train from './train.js';
import cat from './cat.js';
import doll from './doll.js';
import frog from './frog.js';
import spider from './spider.js';
import ghost from './ghost.js';

const ALL_PLUGINS = [
  sword,
  vampire,
  portal,
  shield,
  garden,
  frost,
  lightning,
  charm,
  gravity,
  wind,
  rock,
  magnet,
  time,
  ember,
  hive,
  mirror,
  dice,
  plague,
  tide,
  puppet,
  split,
  rage,
  brew,
  builder,
  ghost,
  hunter,
  amber,
  stitch,
  gladiator,
  parasite,
  origami,
  bomber,
  chest,
  bubble,
  mimic,
  referee,
  angler,
  shade,
  lux,
  tetro,
  sweeper,
  firework,
  snake,
  cue,
  paint,
  chef,
  drum,
  snow,
  weather,
  train,
  cat,
  doll,
  frog,
  spider,
];

const byKey = {};
for (const plugin of ALL_PLUGINS) {
  const errors = validateClientRoleVisualPlugin(plugin);
  if (errors.length > 0) {
    const keyLabel = plugin?.roleKey ?? '<unknown>';
    throw new Error(`Invalid client role visual plugin "${keyLabel}": ${errors.join('; ')}`);
  }
  if (Object.prototype.hasOwnProperty.call(byKey, plugin.roleKey)) {
    throw new Error(`Duplicate client role visual plugin for roleKey "${plugin.roleKey}"`);
  }
  byKey[plugin.roleKey] = plugin;
}

if (Object.keys(byKey).length !== ROLE_CATALOG.length) {
  throw new Error(
    `Client role visual plugin count mismatch: expected ${ROLE_CATALOG.length}, got ${Object.keys(byKey).length}`,
  );
}

const ordered = ROLE_CATALOG.map((meta) => {
  const plugin = byKey[meta.key];
  if (!plugin) {
    throw new Error(`Missing client role visual plugin for ROLE_CATALOG key "${meta.key}"`);
  }
  return plugin;
});

export const ROLE_VISUAL_PLUGINS = Object.freeze(ordered);
export const ROLE_VISUAL_BY_KEY = Object.freeze(byKey);

const ALL_VISUALS = Object.freeze([...ROLE_VISUAL_PLUGINS, ...BOSS_VISUAL_PLUGINS]);
const VISUAL_BY_KEY = Object.freeze(Object.fromEntries(ALL_VISUALS.map((plugin) => [plugin.roleKey, plugin])));

/** 场上全部单位的外观：角色在前，BOSS 一方在后。 */
export const RoleVisualRegistry = Object.freeze({
  get(roleKey) {
    return VISUAL_BY_KEY[roleKey];
  },

  list() {
    return ALL_VISUALS;
  },

  has(roleKey) {
    return Object.prototype.hasOwnProperty.call(VISUAL_BY_KEY, roleKey);
  },

  formatTelemetry(roleKey, telemetry) {
    const plugin = VISUAL_BY_KEY[roleKey];
    if (!plugin) return '';
    return plugin.formatTelemetry(telemetry ?? {});
  },

  formatDemoBadge(roleKey, telemetry) {
    const plugin = VISUAL_BY_KEY[roleKey];
    if (!plugin) return '技能演示';
    return plugin.formatDemoBadge ? plugin.formatDemoBadge(telemetry ?? {}) : '技能演示';
  },

  getAudioProfile(roleKey) {
    return VISUAL_BY_KEY[roleKey]?.audioProfile ?? null;
  },
});

export default RoleVisualRegistry;
