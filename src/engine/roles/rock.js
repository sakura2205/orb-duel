// 落岩（rock）引擎插件：巨石空投、落点伤害与地裂余震。
// 等价基线 src/skills/rock.js：充能 960 tick（冻结暂停、咬合只挡施放）后瞄准最近球，
// 按目标速度做边界反弹预测（空中 66 tick）投出巨石（boulders 集合 kind 'rock'）；
// 巨石落地：清掉落点 125 内的存活传送门（deployable_destroyed 自动发射）、
// 对 165 内球结算伤害（65 内 18 / 外 12，均 +floor(0.6×shield)，impact→hurt 通道）
// 并留下 720 tick 地裂（faults 集合）；地裂激活期间，曾远离 85 以外的球回到
// 断层附近即触发 7 点余震（一次余震后地裂消失）。
// 巨石在全部落岩球施放后统一推进，施法者阵亡不会打断飞行。
import { BALL_RADIUS, DT } from '../../config/constants.js';
import { keepInside } from '../rules/arena.js';
import { applyDamage, applyImpact, releaseGrapple } from '../rules/damage.js';

const ROCK_COOLDOWN_TICKS = 960;
const AIR_TICKS = 66;
const BOULDER_LINGER_TICKS = 60;
const ROCK_INNER_RANGE = 65;
const ROCK_INNER_DAMAGE = 18;
const ROCK_OUTER_RANGE = 165;
const ROCK_OUTER_DAMAGE = 12;
const ROCK_SHIELD_RATIO = 0.6;
const GATE_CLEAR_RANGE = 125;
const FAULT_DURATION_TICKS = 720;
const FAULT_RANGE = 85;
const AFTERSHOCK_DAMAGE = 7;

/**
 * 边界反弹落点预测（等价基线 predict(pos, speed, limit)）：
 * 假定目标以给定速度分量飞行 airTicks 后对场地边界做镜像折返的位置。
 */
function predict(pos, speed, limit) {
  const w = limit - 2 * BALL_RADIUS;
  const offset = pos - BALL_RADIUS + speed * AIR_TICKS * DT;
  return BALL_RADIUS + w - Math.abs((((offset % (2 * w)) + 2 * w) % (2 * w)) - w);
}

/** 存活判断（等价基线 hp 真值检查）。 */
function isAlive(ball) {
  return ball.alive && ball.hp > 0;
}

/** 伤害/坠地后释放检查：任一方阵亡且带咬合关系即解开（等价基线 release 分支）。 */
function releaseDeadGrapples(ctx, candidates) {
  for (const ball of candidates) {
    if (!ball) continue;
    if (isAlive(ball)) continue;
    if (ball.grappledById != null || ball.grappleTargetId != null) releaseGrapple(ctx, ball);
  }
}

/**
 * 巨石落地（等价基线 boulders 循环 ++age === airTicks 分支）：
 * ① 替换主人旧地裂并生成新地裂；② 发射 rock_impact；
 * ③ 清除落点 125 内存活传送门；④ 对 165 内球结算伤害并做咬合释放检查。
 */
function landBoulder(ctx, boulder) {
  const { state } = ctx;
  const tick = state.tick;
  const owner = boulder.ownerId != null ? ctx.ballById(boulder.ownerId) : null;
  const impactX = boulder.impactX;
  const impactY = boulder.impactY;
  // 地裂替换：同一落岩球同时至多一条断层（等价基线 p.fault 覆盖写）
  const previous = state.entities.faults.find((f) => f.ownerId === boulder.ownerId);
  if (previous) ctx.destroyEntity(previous, { silent: true });
  if (owner?.alive) {
    ctx.spawnEntity('faults', {
      kind: 'fault',
      ownerId: boulder.ownerId,
      x: impactX,
      y: impactY,
      endTick: tick + FAULT_DURATION_TICKS,
      outIds: {},
    }, FAULT_DURATION_TICKS);
  }
  ctx.emit('rock_impact', {
    ballId: boulder.ownerId,
    eid: boulder.eid,
    x: impactX,
    y: impactY,
    innerDamage: ROCK_INNER_DAMAGE,
    outerDamage: ROCK_OUTER_DAMAGE,
  });
  // 巨石砸门：清除落点 125 内存活传送门使者的门（自动发 deployable_destroyed 'portal'）
  for (const gate of [...state.entities.portals]) {
    const portal = gate.ownerId != null ? ctx.ballById(gate.ownerId) : null;
    if (!portal || !isAlive(portal) || portal.roleKey !== 'portal') continue;
    if (Math.hypot(gate.x - impactX, gate.y - impactY) <= GATE_CLEAR_RANGE) {
      ctx.destroyEntity(gate, { destroyerId: boulder.ownerId });
    }
  }
  // 落点伤害（基线无阵营过滤，全部其他存活球；护盾加成随伤害一起被护盾吸收）
  for (const target of state.balls) {
    if (target.id === boulder.ownerId || !isAlive(target)) continue;
    const d = Math.hypot(target.x - impactX, target.y - impactY);
    if (d > ROCK_OUTER_RANGE) continue;
    const base = d <= ROCK_INNER_RANGE ? ROCK_INNER_DAMAGE : ROCK_OUTER_DAMAGE;
    applyDamage(ctx, target, base + Math.floor(ROCK_SHIELD_RATIO * target.shield), {
      source: owner,
      kind: 'rock_impact',
    });
    releaseDeadGrapples(ctx, [target, owner]);
  }
}

/**
 * 巨石推进（等价基线 boulders 全局循环 + 过期过滤）：
 * 每枚巨石 age 每 tick +1（含施放当帧，等价基线 ++r.age），命中空中时长即落地；
 * 超过滞空 + 60 tick 的巨石静默移除。与爆骰共用集合，按 kind 区分。
 */
export function advanceBoulders(ctx) {
  for (const rock of [...ctx.state.entities.boulders]) {
    if (rock.kind !== 'rock') continue;
    const age = ++rock.age;
    rock.impacted = age >= AIR_TICKS;
    rock.flightProgress = Math.min(1, age / AIR_TICKS);
    rock.impactProgress = Math.max(0, Math.min(1, (age - AIR_TICKS) / BOULDER_LINGER_TICKS));
    if (age === AIR_TICKS) landBoulder(ctx, rock);
    if (age >= AIR_TICKS + BOULDER_LINGER_TICKS) ctx.destroyEntity(rock, { silent: true });
  }
}

/** 断层余震维护（等价基线 p.fault 分支）：过期清除；曾远离者回心触发余震。 */
function maintainFault(ctx, ball) {
  const fault = ctx.state.entities.faults.find((f) => f.ownerId === ball.id);
  if (!fault) return;
  if (ctx.tick >= fault.endTick) {
    ctx.destroyEntity(fault, { silent: true });
    return;
  }
  for (const target of ctx.state.balls) {
    if (target === ball || !isAlive(target)) continue;
    if (Math.hypot(target.x - fault.x, target.y - fault.y) > FAULT_RANGE) {
      fault.outIds[target.id] = true;
      continue;
    }
    if (fault.outIds[target.id]) {
      ctx.destroyEntity(fault, { silent: true });
      const dealt = applyImpact(ctx, target, AFTERSHOCK_DAMAGE, ball, { kind: 'rock_aftershock' });
      ctx.emit('rock_aftershock', {
        ballId: ball.id,
        targetId: target.id,
        damage: dealt,
      });
      break;
    }
  }
}

export const rockPlugin = {
  roleKey: 'rock',
  initRoleState() {
    return { cool: 0 };
  },
  onTick(ball, ctx) {
    const { state } = ctx;
    const rs = ball.roleState;
    // ① 地裂维护（冻结中也结算，等价基线顺序）
    maintainFault(ctx, ball);
    // ② 充能：冻结完全暂停（等价基线 continue）
    if (ball.frozenTicks > 0) return;
    rs.cool = Math.min(ROCK_COOLDOWN_TICKS, rs.cool + ctx.cooldownStep(ball));
    // ③ 施放：被咬合只挡施放（等价基线 held 分支）；冷却满即清零，无目标也清零
    if (ball.grappledById == null && rs.cool >= ROCK_COOLDOWN_TICKS) {
      rs.cool = 0;
      const target = state.balls
        .filter((other) => other !== ball && isAlive(other))
        .sort((a, b) => Math.hypot(a.x - ball.x, a.y - ball.y) - Math.hypot(b.x - ball.x, b.y - ball.y))[0];
      if (target) {
        // 速度因子：目标被咬/咬人/冻结视为静止，被击退按 2.5 倍速预测（等价基线）
        const factor = target.grappledById != null || target.grappleTargetId != null || target.frozenTicks > 0
          ? 0
          : target.push
            ? 2.5
            : 1;
        const impact = {
          x: predict(target.x, target.vx * factor, state.width),
          y: predict(target.y, target.vy * factor, state.height),
        };
        keepInside(state.edges, impact, BALL_RADIUS);
        const boulder = ctx.spawnEntity('boulders', {
          kind: 'rock',
          ownerId: ball.id,
          x: ball.x,
          y: ball.y,
          impactX: impact.x, impactY: impact.y, targetX: impact.x, targetY: impact.y,
          airTicks: AIR_TICKS, lingerTicks: BOULDER_LINGER_TICKS,
          age: 0,
        }, AIR_TICKS + BOULDER_LINGER_TICKS);
        ctx.emit('rock_drop', {
          ballId: ball.id,
          eid: boulder.eid,
          x: ball.x,
          y: ball.y,
          impactDelayTicks: AIR_TICKS,
        });
      }
    }
  },
  onWallBounce(ball) {
    return Math.floor(ball.roleState.cool / 160);
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball, ctx) {
    const fault = ctx.state.entities.faults.find((f) => f.ownerId === ball.id);
    if (fault) ctx.destroyEntity(fault, { silent: true });
  },
  getTelemetry(ball, ctx) {
    return {
      kind: 'rock',
      dropTicksRemaining: Math.max(0, ROCK_COOLDOWN_TICKS - (ball.roleState.cool ?? 0)),
      faultActive: ctx.state.entities.faults.some((f) => f.ownerId === ball.id),
    };
  },
  tickOrder: 100,
};
