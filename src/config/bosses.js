// BOSS 战配置：挑战者全员同队，与 BOSS 及其随从对打。这里的单位不进 ROLE_CATALOG，不参与随机选角。

export const SQUAD_FACTION = 'squad';
export const BOSS_FACTION = 'boss';
export const SQUAD_SIZE_MIN = 1;

/** BOSS 随从的强度倍率：伤害、伤害范围与射程都按本体折算。 */
export const CRATER_SCALE = 0.3;

/** 被地震掀飞后在空中停留的 tick 数。 */
export const AIRBORNE_TICKS = 96;

/** 生命按挑战者人数计算：hpPerSeat × 人数。 */
export const BOSS_CATALOG = Object.freeze([
  Object.freeze({
    key: 'volcano',
    name: '火山',
    color: '#ff7a2e',
    radius: 66,
    hpPerSeat: 185,
    summary: '几乎不动，血量随挑战人数增加。',
    skills: Object.freeze([
      '喷发：向周围抛出熔岩，砸中扣血，落地留下 4 秒岩浆，踩上持续扣血。',
      '熔岩流：朝一个随机方向平推到场边，沿途同样留下 4 秒岩浆。',
      '岩壳：岩浆冷却后变成障碍，被小球撞 3 次后碎掉。',
      '第二阶段：生命低于 35% 时，在随机 3 处升起小火山，技能相同，伤害和范围为本体的 30%。',
      '地脉：本体与小火山定期相连，连线处地震，把小球震飞到附近的随机位置。',
    ]),
  }),
]);

export const BOSS_BY_KEY = Object.freeze(Object.fromEntries(BOSS_CATALOG.map((boss) => [boss.key, boss])));

/** 场上属于 BOSS 一方的全部单位；随从的生命按本体生命上限折算。 */
export const BOSS_UNIT_BY_KEY = Object.freeze({
  ...BOSS_BY_KEY,
  crater: Object.freeze({ key: 'crater', name: '小火山', color: '#ff9a4d', radius: 40, hpRatio: 0.08 }),
});
