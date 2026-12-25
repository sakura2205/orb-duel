// 随机道具目录。开启道具后，场上会不定时刷新，任何球碰到就捡起并立即生效。
// 效果数值供引擎结算，展示文案供设置弹窗与浮动文字使用。

export const ITEM_CATALOG = Object.freeze([
  Object.freeze({ key: 'heal', name: '急救包', description: '回复 12 点生命', amount: 12 }),
  Object.freeze({ key: 'shield', name: '护盾', description: '获得 8 点护盾', amount: 8 }),
  Object.freeze({ key: 'haste', name: '疾速', description: '6 秒内技能冷却快一倍，移动加快 25%', ticks: 720 }),
  Object.freeze({ key: 'power', name: '强攻', description: '6 秒内技能伤害提高 30%', ticks: 720 }),
  Object.freeze({ key: 'star', name: '无敌星', description: '2 秒内不受任何伤害', ticks: 240 }),
]);

export const ITEM_BY_KEY = Object.freeze(
  Object.fromEntries(ITEM_CATALOG.map((item) => [item.key, item])),
);

/** 道具半径。 */
export const ITEM_RADIUS = 18;

/** 场上同时存在的道具上限。 */
export const ITEM_LIMIT = 3;

/** 道具留在场上的时长（10 秒）。 */
export const ITEM_LIFE_TICKS = 1200;

/** 开局到第一个道具的等待时间（3 秒）。 */
export const ITEM_FIRST_TICK = 360;

/** 两次刷新的间隔在 4～7 秒之间随机。 */
export const ITEM_INTERVAL_MIN_TICKS = 480;
export const ITEM_INTERVAL_SPREAD_TICKS = 360;

/** 疾速：冷却推进倍数与移动倍率。 */
export const HASTE_COOLDOWN_STEP = 2;
export const HASTE_PACE = 1.25;

/** 强攻：伤害倍率，结果向上取整。 */
export const POWER_DAMAGE_SCALE = 1.3;
