// 花匠（garden）引擎插件：荆棘播种、成熟与花击。
// 等价基线 src/skills/garden.js（视觉/音效/flowers 展示集合省略）：
// - 每 480 tick 在脚下播种一株荆棘（ctx.ready 等价基线 !held && !frozen && ++growth >= period；
//   被咬合/冻结时冷却暂停），每主 cap 6，超限静默移除最旧（等价基线 push + shift）。
// - 荆棘 90 tick 成熟后可击；从最新到最旧扫描（等价基线 i 从末尾递减），首个进入半径的
//   存活球触发花击：荆棘消耗为花（garden_thorn_hit），对目标结算 9 伤害（开花后 720 tick +3，
//   半径 63 → 77，garden_thorn 通道），花匠回复 2（开花 +1）；每株每 tick 至多击一球，
//   主人阵亡即停止扫描（等价基线 i >= 0 && p.hp）。
// 实体：entities.thorns（荆棘，可摧毁部署物 kind 'thorn'）——被黑洞吞（180 半径）/主人阵亡
// 时由 ctx.destroyEntity / 引擎 purgeOwnedDeployables 自动发 deployable_destroyed。
const THORN_DAMAGE = 9;
const NECTAR_HEAL = 2;
const SOW_PERIOD_TICKS = 480;
const SEEDLING_TICKS = 90;
const BLOOM_TICKS = 720;
const THORN_REACH = 63;
const BLOOM_RADIUS_BONUS = 14;
const BLOOM_DAMAGE_BONUS = 3;
const BLOOM_HEAL_BONUS = 1;
const THORN_CAP = 6;

/** 存活判断（等价基线 hp 真值）。 */
function isLiving(ball) {
  return ball.alive && ball.hp > 0;
}

/**
 * 花击结算（等价基线命中分支：splice → flowers.push → hurt → 回血 → 释放交由引擎）。
 * 花击属主动消耗而非被摧毁：荆棘静默移除，garden_thorn_hit 承载语义。
 */
function strikeThorn(ctx, ball, thorn, target, bloomed) {
  ctx.destroyEntity(thorn, { silent: true });
  const damage = THORN_DAMAGE + (bloomed ? BLOOM_DAMAGE_BONUS : 0);
  const heal = NECTAR_HEAL + (bloomed ? BLOOM_HEAL_BONUS : 0);
  const dealt = ctx.applyDamage(target, damage, { source: ball, kind: 'garden_thorn' });
  // 回血上限与死亡保护由引擎 heal 通道处理（等价基线 min(nectar, maxHp - hp) + if (p.hp)）
  const healed = ctx.heal(ball, heal, 'garden_nectar');
  ctx.emit('garden_thorn_hit', {
    ballId: ball.id,
    targetId: target.id,
    eid: thorn.eid,
    bloomed,
    damage: dealt,
    heal: healed,
    x: thorn.x,
    y: thorn.y,
  });
}

export const gardenPlugin = {
  roleKey: 'garden',
  initRoleState(ball) {
    // 防御式：同时原地写入并返回同一对象（当前 spawnBalls 丢弃返回值，范例插件均为 return 风格）
    ball.roleState = { age: 0 };
    return ball.roleState;
  },
  onTick(ball, ctx) {
    const { state } = ctx;
    const tick = ctx.tick;
    // ① 播种（ctx.ready 等价基线 growth 冷却；被咬合/冻结暂停）
    if (ctx.ready(ball, SOW_PERIOD_TICKS)) {
      const thorn = ctx.spawnEntity('thorns', {
        kind: 'thorn',
        ownerId: ball.id,
        x: ball.x,
        y: ball.y,
        born: tick,
      });
      ctx.emit('garden_seed', { ballId: ball.id, eid: thorn.eid, x: thorn.x, y: thorn.y });
      const mine = state.entities.thorns.filter((seed) => seed.ownerId === ball.id);
      if (mine.length > THORN_CAP) ctx.destroyEntity(mine[0], { silent: true });
    }
    // ② 花击扫描：从最新到最旧；先取出自己的荆棘，击杀另一名荆棘师会让全局数组变短。主人阵亡即停
    const thorns = state.entities.thorns.filter((thorn) => thorn.ownerId === ball.id);
    for (let i = thorns.length - 1; i >= 0 && isLiving(ball); i--) {
      const thorn = thorns[i];
      const age = tick - thorn.born;
      const bloomed = age >= BLOOM_TICKS;
      const radius = THORN_REACH + (bloomed ? BLOOM_RADIUS_BONUS : 0);
      Object.assign(thorn, { ageTicks: age, mature: age >= SEEDLING_TICKS, bloomed, radius });
      if (!thorn.mature) continue;
      // 开花只改变范围和数值。命中才消耗荆棘、扣血、回血。
      if (age === BLOOM_TICKS) {
        ctx.emit('garden_bloom', {
          ballId: ball.id, eid: thorn.eid, x: thorn.x, y: thorn.y,
          radius, damage: THORN_DAMAGE + BLOOM_DAMAGE_BONUS, heal: NECTAR_HEAL + BLOOM_HEAL_BONUS,
        });
      }
      for (const target of state.balls) {
        if (target === ball || !isLiving(target)) continue;
        if ((thorn.x - target.x) ** 2 + (thorn.y - target.y) ** 2 > radius * radius) continue;
        strikeThorn(ctx, ball, thorn, target, bloomed);
        break;
      }
    }
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated() {},
  getTelemetry(ball, ctx) {
    const plantCount = ctx.state.entities.thorns.filter((seed) => seed.ownerId === ball.id).length;
    return {
      kind: 'garden',
      plantCount,
      sowTicksRemaining: Math.max(0, SOW_PERIOD_TICKS - (ball.roleState.age ?? 0)),
      paused: ball.grappledById != null,
    };
  },
  tickOrder: 50,
};
