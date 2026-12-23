// 蜂群女王（hive）引擎插件：孵化追击蜂、蜂刺与蜂蜜减速。
// 每 480 tick 孵出 3 只工蜂；存活敌人至少 3 名时孵出 4 只并获得 5 盾（上限 12）
//（初速纵向散射 ±115，780 tick 寿命）；工蜂追踪最近的存活球（含友军，等价基线
// enemies = 全部其他存活球），每 tick 衰减 0.94 并向目标加速，36 距离内蜇出 4 伤
// 后化为蜂蜜（300 tick）；目标处于击退/踏浪/半血狂战加成且与蜂相向时改判撞散
//（无伤害、蜂同样化蜜，等价基线 '撞散' 分支）；蜂蜜每 tick 刷新 65 距离内
// 非施法者的 slowUntil = tick + 12（0.65 减速由移动链统一实现）。
// 工蜂归 entities.missiles（kind 'bee'，管线 fly 跳过，由本插件推进，移除时经
// destroyEntity 自动发 deployable_destroyed entityKind 'bee'）；蜂蜜归
// entities.honey（非可摧毁部署物，消亡无事件）。冷却冻结/咬合暂停（ctx.ready）。
// 契约：纯插件钩子（碰撞/投射管线无需本模块导出 helper）。
import { DT } from '../../config/constants.js';
import { othersOf, nearestEnemies } from '../rules/targeting.js';

const HATCH_PERIOD_TICKS = 480;
const BEE_LIFE_TICKS = 780;
const HONEY_LIFE_TICKS = 300;
const BEE_STING_DAMAGE = 4;
const BEE_STING_RADIUS = 36;
const HONEY_SLOW_RADIUS = 65;
const HONEY_SLOW_TICKS = 12;
const BEE_HOMING_DECAY = 0.94;
const BEE_HOMING_ACCEL = 24;
/** 孵化纵向散射初速（等价基线 dy ∈ [-115, 0, 115]）。 */
const HATCH_SPREAD_VY = [-115, 0, 115];

/** 本球的全部工蜂记录（missiles 集合 kind 'bee'，按出生序）。 */
function beesOf(ctx, ball) {
  return ctx.state.entities.missiles.filter(
    (record) => record.kind === 'bee' && record.ownerId === ball.id,
  );
}

/** 本球的全部蜂蜜池记录（honey 集合，按出生序）。 */
function honeyPoolsOf(ctx, ball) {
  return ctx.state.entities.honey.filter((record) => record.ownerId === ball.id);
}

/** 撞散判定（等价基线 '撞散' 分支）：目标带击退/踏浪/半血狂战加成且与蜂相向。 */
function isScattered(target, bee, tick) {
  const boosted = Boolean(target.push)
    || target.surfUntil > tick
    || (target.roleKey === 'rage' && target.hp < target.maxHp / 2);
  return boosted && target.vx * bee.vx + target.vy * bee.vy < 0;
}

/** 工蜂蜇中结算并化为蜂蜜（等价基线蜂刺 + b.honey 转化分支）。 */
function stingIntoHoney(ctx, ball, bee, target) {
  const tick = ctx.tick;
  const scattered = isScattered(target, bee, tick);
  if (scattered) {
    // 撞散：无伤害，仅记账（等价基线 cast('撞散')）
    ctx.cast(ball);
  } else {
    const dealt = ctx.hit(ball, target, BEE_STING_DAMAGE, { kind: 'hive_sting' });
    ctx.emit('hive_sting', { beeEid: bee.eid, targetId: target.id, damage: dealt });
  }
  // 只有迎面高速撞散触发 deployable_destroyed。
  // 原地留下蜂蜜实体（等价基线 b.honey = true + end 重置为 +300）
  ctx.destroyEntity(bee, { silent: !scattered, destroyerId: target.id });
  if (!ball.alive) return;
  ctx.spawnEntity('honey', {
    kind: 'honey',
    ownerId: ball.id,
    x: bee.x,
    y: bee.y,
    endTick: tick + HONEY_LIFE_TICKS,
  }, HONEY_LIFE_TICKS);
}

export const hivePlugin = {
  roleKey: 'hive',
  initRoleState() {
    return { age: 0, lastAt: -1 };
  },
  onTick(ball, ctx) {
    const { state } = ctx;
    const tick = state.tick;
    // ① 孵化：按孵化时的存活敌人数判定加成，冻结或咬合时冷却暂停。
    if (ctx.ready(ball, HATCH_PERIOD_TICKS)) {
      ctx.cast(ball);
      const beeEids = [];
      const crowded = nearestEnemies(ball, state).length >= 3;
      const spread = crowded ? [-150, -50, 50, 150] : HATCH_SPREAD_VY;
      if (crowded) ball.shield = Math.min(12, ball.shield + 5);
      for (const vy of spread) {
        const bee = ctx.spawnEntity('missiles', {
          kind: 'bee',
          ownerId: ball.id,
          x: ball.x,
          y: ball.y,
          vx: 0,
          vy,
          honey: false,
          endTick: tick + BEE_LIFE_TICKS,
        }, BEE_LIFE_TICKS);
        beeEids.push(bee.eid);
      }
      ctx.emit('hive_spawn', { ballId: ball.id, beeEids });
    }
    advanceBees(ball, ctx);
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball, ctx) {
    ctx.clearOwned('honey', ball.id);
  },
  getTelemetry(ball, ctx) {
    return {
      kind: 'hive',
      beeCount: beesOf(ctx, ball).length,
      hatchTicksRemaining: Math.max(0, HATCH_PERIOD_TICKS - (ball.roleState.age ?? 0)),
    };
  },
  tickOrder: 140,
};

export function advanceBees(ball, ctx) {
  const { state, tick } = ctx;
  // ② 工蜂推进（含当 tick 新孵的蜂，等价基线 push 后紧跟 filter 的处理次序）
  for (const bee of beesOf(ctx, ball)) {
    if (!ball.alive) break;
    // 寿命到限：工蜂静默消散。
    if (tick >= bee.endTick) {
      ctx.destroyEntity(bee, { silent: true });
      continue;
    }
    const target = othersOf(ball, state)
      .sort((a, c) => Math.hypot(a.x - bee.x, a.y - bee.y) - Math.hypot(c.x - bee.x, c.y - bee.y))[0]
      ?? null;
    // 无存活目标：工蜂直接消散（等价基线 return false）
    if (!target) {
      ctx.destroyEntity(bee, { silent: true });
      continue;
    }
    const angle = Math.atan2(target.y - bee.y, target.x - bee.x);
    bee.vx = bee.vx * BEE_HOMING_DECAY + Math.cos(angle) * BEE_HOMING_ACCEL;
    bee.vy = bee.vy * BEE_HOMING_DECAY + Math.sin(angle) * BEE_HOMING_ACCEL;
    bee.x += bee.vx * DT;
    bee.y += bee.vy * DT;
    if (Math.hypot(target.x - bee.x, target.y - bee.y) < BEE_STING_RADIUS) {
      stingIntoHoney(ctx, ball, bee, target);
    }
  }
  // ③ 蜂蜜推进：到期移除；每 tick 刷新 65 内非施法者的减速（等价基线 honey 分支，
  //    含阵亡球，与基线一致；slowUntil 直接覆盖刷新）
  for (const pool of honeyPoolsOf(ctx, ball)) {
    if (tick >= pool.endTick) {
      ctx.destroyEntity(pool);
      continue;
    }
    for (const t of state.balls) {
      if (t !== ball && Math.hypot(t.x - pool.x, t.y - pool.y) < HONEY_SLOW_RADIUS) {
        t.slowUntil = tick + HONEY_SLOW_TICKS;
      }
    }
  }
}
