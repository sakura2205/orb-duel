// 引力法（gravity）引擎插件：黑洞井、质量吞噬与坍缩。
// 等价基线 src/skills/gravity.js（gravity + gravityMove 全链，视觉/音效省略）：
// - 蓄能施法：非冻结时蓄能（1080 tick 满；被咬合 +0.75/tick 慢充），满蓄且未被咬合时
//   清零轨道并在最近存活球附近（clamp 110 边距）放置黑洞井（gravity_well_spawn）；
//   无目标时轨道照样清零（等价基线 b.orbit = 0 先于目标判定）。
// - 井演化（每名井主在 onTick 只推进自己的井，模仿者委托执行时同样只推进自己的）：
//   主人阵亡井立即消散；age 自增，前 179 tick 每吞一个 65 内其他存活球 mass +1/24（cap 4）；
//   age === 180 坍缩：吞 180 内荆棘 / 70 内门（deployable_destroyed 由 ctx.destroyEntity
//   自动发，destroyerId 为井主），并对 210 内其他球结算
//   floor(mass) + round(24 × (1 - 0.8d/210)) + floor(0.8×shield)（gravity_collapse 通道）；
//   age ≥ 234 移除（等价基线 filter age < lifeTicks + 54）。
// - 可选钩子 applyFieldForce（引擎移动链对每球调用，先于速度位移）：
//   等价基线 gravityMove(b)——对 210 内非自有/机主存活/未过期（age < 180）的井施加
//   螺旋牵引位移（直接改 ball.x/y）。
// - roleState.orbit 初始化为 0：charm 心碎通知 +210、frost 解冻 +60 跨角色直改，字段必须常在。
// 实体：entities.wells（非部署物，无 deployable_destroyed）。
import { DT } from '../../config/constants.js';
import { keepInside } from '../rules/arena.js';

const ORBIT_DELAY_TICKS = 1080;
const ORBIT_HELD_RATE = 0.75;
const WELL_SPAWN_MARGIN = 110;
const WELL_LIFE_TICKS = 180;
const WELL_LINGER_TICKS = 54;
const MASS_ABSORB_RADIUS = 65;
const MASS_PER_ABSORB = 1 / 24;
const MASS_CAP = 4;
const THORN_SWALLOW_RADIUS = 180;
const GATE_SWALLOW_RADIUS = 70;
const PULL_RADIUS = 210;
const PULL_POWER = 24;
const PULL_DAMAGE_FALLOFF = 0.8;
const PULL_FORCE_RANGE = 70;
const PULL_WINDUP_TICKS = 24;
const COLLAPSE_SHIELD_SCALE = 0.8;

/** 存活判断（等价基线 hp 真值）。 */
function isLiving(ball) {
  return ball.alive && ball.hp > 0;
}

/** 质量吞噬：65 内每个其他存活球 +1/24（等价基线 w.mass = min(4, (w.mass||0) + 1/24)）。 */
function absorbMass(ctx, well, owner) {
  for (const target of ctx.state.balls) {
    if (target === owner || !isLiving(target)) continue;
    if (Math.hypot(target.x - well.x, target.y - well.y) < MASS_ABSORB_RADIUS) {
      well.mass = Math.min(MASS_CAP, well.mass + MASS_PER_ABSORB);
    }
  }
}

/**
 * 吞噬部署物（等价基线 collapse 内的 plants/gates filter）：荆棘 180 / 门 70，
 * 非井主所有的才吞；destroyerId 归因井主，deployable_destroyed 自动发射。
 */
function swallowDeployables(ctx, well, owner, ball) {
  if (ball.roleKey === 'garden') {
    for (const thorn of [...ctx.state.entities.thorns]) {
      if (thorn.ownerId !== ball.id) continue;
      if (Math.hypot(thorn.x - well.x, thorn.y - well.y) <= THORN_SWALLOW_RADIUS) {
        ctx.destroyEntity(thorn, { destroyerId: owner.id });
      }
    }
  } else if (ball.roleKey === 'portal') {
    for (const gate of [...ctx.state.entities.portals]) {
      if (gate.ownerId !== ball.id) continue;
      if (Math.hypot(gate.x - well.x, gate.y - well.y) <= GATE_SWALLOW_RADIUS) {
        ctx.destroyEntity(gate, { destroyerId: owner.id });
      }
    }
  }
}

/** 坍缩（等价基线 age === lifeTicks 分支）：吞部署物 → 210 内结算伤害 → 发坍缩事件。 */
function collapseWell(ctx, well, owner) {
  const coreBonus = Math.floor(well.mass);
  let totalDealt = 0;
  for (const ball of ctx.state.balls) {
    if (ball === owner || !isLiving(ball)) continue;
    swallowDeployables(ctx, well, owner, ball);
    const d = Math.hypot(well.x - ball.x, well.y - ball.y);
    if (d > PULL_RADIUS) continue;
    const n = coreBonus
      + Math.round(PULL_POWER * (1 - (PULL_DAMAGE_FALLOFF * d) / PULL_RADIUS))
      + Math.floor(COLLAPSE_SHIELD_SCALE * ball.shield);
    // 单次 hurt 合并结算（等价基线 hurt(b, n + floor(0.8×shield))；来源中途阵亡不中断循环）
    totalDealt += ctx.applyDamage(ball, n, { source: owner, kind: 'gravity_collapse' });
  }
  ctx.emit('gravity_well_collapse', {
    ballId: owner.id,
    eid: well.eid,
    x: well.x,
    y: well.y,
    damage: totalDealt,
    coreBonus,
  });
}

/** 推进 owner 自己的井一个 tick，并清理超龄井（等价基线 filter age < lifeTicks + 54）。 */
function advanceWells(ctx, owner) {
  for (const well of ctx.state.entities.wells.filter((w) => w.ownerId === owner.id)) {
    // 坍缩可能反伤井主致死，其余井已随阵亡清理。
    if (!isLiving(owner)) return;
    well.age += 1;
    well.collapsed = well.age >= WELL_LIFE_TICKS;
    well.activeProgress = Math.min(1, well.age / WELL_LIFE_TICKS);
    well.collapseProgress = Math.max(0, Math.min(1, (well.age - WELL_LIFE_TICKS) / WELL_LINGER_TICKS));
    if (well.age < WELL_LIFE_TICKS) {
      absorbMass(ctx, well, owner);
      continue;
    }
    if (well.age === WELL_LIFE_TICKS) collapseWell(ctx, well, owner);
    else if (well.age >= WELL_LIFE_TICKS + WELL_LINGER_TICKS) ctx.destroyEntity(well, { silent: true });
  }
}

export const gravityPlugin = {
  roleKey: 'gravity',
  initRoleState(ball) {
    // orbit 必须存在：charm 心碎 +210 / frost 解冻 +60 跨角色直改。
    // 防御式：同时原地写入并返回同一对象（当前 spawnBalls 丢弃返回值，范例插件均为 return 风格）
    ball.roleState = { orbit: 0, lastAt: -1 };
    return ball.roleState;
  },
  onTick(ball, ctx) {
    const rs = ball.roleState;
    // ① 蓄能与施法（等价基线 v===8 分支；冻结时不蓄力）
    if (ball.frozenTicks <= 0) {
      rs.orbit = Math.min(
        ORBIT_DELAY_TICKS,
        rs.orbit + (ball.grappledById != null ? ORBIT_HELD_RATE : 1) * ctx.cooldownStep(ball),
      );
      // 被咬合只充能不放（等价基线 held continue）
      if (rs.orbit >= ORBIT_DELAY_TICKS && ball.grappledById == null) {
        rs.orbit = 0;
        const target = ctx.state.balls
          .filter((other) => other !== ball && isLiving(other))
          .sort(
            (a, b) => Math.hypot(a.x - ball.x, a.y - ball.y) - Math.hypot(b.x - ball.x, b.y - ball.y),
          )[0];
        if (target) {
          const center = {
            x: Math.min(ctx.state.width - WELL_SPAWN_MARGIN, Math.max(WELL_SPAWN_MARGIN, target.x)),
            y: Math.min(ctx.state.height - WELL_SPAWN_MARGIN, Math.max(WELL_SPAWN_MARGIN, target.y)),
          };
          keepInside(ctx.state.edges, center, WELL_SPAWN_MARGIN);
          const well = ctx.spawnEntity('wells', {
            ownerId: ball.id,
            ...center,
            age: 0,
            mass: 0,
            activeTicks: WELL_LIFE_TICKS,
            collapseTicks: WELL_LINGER_TICKS,
          }, WELL_LIFE_TICKS + WELL_LINGER_TICKS);
          ctx.emit('gravity_well_spawn', { ballId: ball.id, eid: well.eid, ...center, pullRadius: PULL_RADIUS });
        }
      }
    }
    // ② 井演化
    advanceWells(ctx, ball);
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball, ctx) {
    ctx.clearOwned('wells', ball.id);
  },
  /**
   * 场地力钩子（等价基线 gravityMove(b)；引擎移动链对每球调用，先于速度位移）。
   * 跳过自有机 / 机主阵亡 / 已过期（age ≥ 180）井；螺旋牵引直接改写 ball.x/y。
   */
  applyFieldForce(ball, _field, ctx) {
    for (const well of ctx.state.entities.wells) {
      if (well.ownerId === ball.id) continue;
      const owner = ctx.ballById(well.ownerId);
      if (!owner || !isLiving(owner) || well.age >= WELL_LIFE_TICKS) continue;
      const dx = well.x - ball.x;
      const dy = well.y - ball.y;
      const d = Math.hypot(dx, dy);
      if (d >= PULL_RADIUS) continue;
      const force = Math.min(1, (PULL_RADIUS - d) / PULL_FORCE_RANGE) * Math.min(1, well.age / PULL_WINDUP_TICKS);
      const k = (force * DT) / Math.max(80, d);
      ball.x += (dx * 360 - dy * 225) * k;
      ball.y += (dy * 360 + dx * 225) * k;
    }
  },
  getTelemetry(ball) {
    return {
      kind: 'gravity',
      wellTicksRemaining: Math.max(0, ORBIT_DELAY_TICKS - (ball.roleState.orbit ?? 0)),
      chargingSlow: ball.grappledById != null,
    };
  },
  tickOrder: 80,
};
