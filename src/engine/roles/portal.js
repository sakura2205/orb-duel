// 传送门（portal）引擎插件：门阵列、共鸣充能与传送光束。
// 等价基线 src/skills/portal.js（warp + portals 全链，视觉/音效省略）：
// - 每 360 tick（tick % 360 === 0，主人存活且未冻结时）在脚下 clamp 场地内开设一门，
//   每主 cap 8，超限静默移除最旧（等价基线 gates.push + shift）。
// - 门被其他存活球进入 → 共鸣充能（portal_resonate，此后该门 +3 光束伤害加成）。
// - 主人新进入任一门（未被咬合）→ 随机传送到另一门并清空轨迹，消耗两门共鸣，
//   射出光束（240 tick，伤害 14 + 3×共鸣门数；命中距门间线段 R+7 内的球，每球每束至多一次，
//   任意阵营均可被命中——等价基线 FFA；主人阵亡光束立即消散）。
// 实体：entities.portals（门，可摧毁部署物 kind 'portal'；主人阵亡清理由引擎
// finalizeDeath/purgeOwnedDeployables 与黑洞吞自动发 deployable_destroyed）
// + entities.beams（光束，非部署物，kind 'beam'）。管线 fly 不推进二者，由本插件自推进。
// 每名主人在 onTick 只推进自己的光束（模仿者委托执行时同样只推进自己的）。
import { BALL_RADIUS } from '../../config/constants.js';
import { keepInside } from '../rules/arena.js';

const BEAM_DAMAGE = 14;
const BEAM_LIFE_TICKS = 240; // 基线 beamLife = 2 秒
const RESONANCE_BONUS = 3;
const GATE_PERIOD_TICKS = 360;
const GATE_CAP = 8;
const GATE_TOUCH_RANGE = BALL_RADIUS + 27; // 基线 inside 的 (R + 27)
const BEAM_HIT_RANGE = BALL_RADIUS + 7; // 基线光束命中 (R + 7)

/** 存活判断（等价基线 b.hp 真值）。 */
function isLiving(ball) {
  return ball.alive && ball.hp > 0;
}

/** 球心与门心的距离是否在共鸣/进入半径内（等价基线 inside）。 */
function insideGate(ball, gate) {
  return (ball.x - gate.x) ** 2 + (ball.y - gate.y) ** 2 <= GATE_TOUCH_RANGE ** 2;
}

/** 该主人的全部门（数组序 = 放置序，最旧在前）。 */
function ownedGates(state, ballId) {
  return state.entities.portals.filter((gate) => gate.ownerId === ballId);
}

/**
 * 门阵列推进（等价基线 warp(b)：共鸣充能 → 进入检测与传送 → 周期开门）。
 * 仅在主人存活且未冻结时被 onTick 调用（等价基线 portals() 的调用条件）。
 */
function warpGates(ball, ctx) {
  const { state } = ctx;
  const tick = ctx.tick;
  const gates = ownedGates(state, ball.id);
  let entry = null;
  for (const gate of gates) {
    // 共鸣充能：任一其他存活球位于门内（等价基线 p.charged 置位）
    if (!gate.charged) {
      const resonating = state.balls.some((t) => t !== ball && isLiving(t) && insideGate(t, gate));
      if (resonating) {
        gate.charged = true;
        ctx.emit('portal_resonate', { ballId: ball.id, eid: gate.eid, bonusDamage: RESONANCE_BONUS });
      }
    }
    // 进入检测：新进入（上一 tick 不在门内）且未被咬合（等价基线 touching && !p.inside && !b.held）
    const touching = insideGate(ball, gate);
    if (touching && !gate.inside && ball.grappledById == null && !entry) entry = gate;
    gate.inside = touching;
  }
  if (entry && gates.length > 1) {
    // 传送：随机另一门；消耗双方共鸣并射出光束（等价基线 choices + exit + beams.push）
    const choices = gates.filter((gate) => gate !== entry);
    const exit = ctx.pickRandom(choices);
    const fromX = ball.x;
    const fromY = ball.y;
    ball.x = exit.x;
    ball.y = exit.y;
    ball.trail = [];
    for (const gate of gates) gate.inside = insideGate(ball, gate);
    const bonus = (entry.charged ? RESONANCE_BONUS : 0) + (exit.charged ? RESONANCE_BONUS : 0);
    entry.charged = false;
    exit.charged = false;
    ctx.spawnEntity('beams', {
      kind: 'beam',
      ownerId: ball.id,
      aEid: entry.eid,
      zEid: exit.eid,
      ax: entry.x,
      ay: entry.y,
      zx: exit.x,
      zy: exit.y,
      bonus,
      leftTicks: BEAM_LIFE_TICKS,
      hitIds: {},
    }, BEAM_LIFE_TICKS);
    ctx.emit('portal_warp', {
      ballId: ball.id,
      fromEid: entry.eid,
      toEid: exit.eid,
      fromX,
      fromY,
      toX: exit.x,
      toY: exit.y,
    });
  }
  // 周期开门：clamp 到场地内；cap 8 超限静默移除最旧（等价基线 push + shift）
  if (tick % GATE_PERIOD_TICKS === 0) {
    const gate = ctx.spawnEntity('portals', {
      kind: 'portal',
      ownerId: ball.id,
      x: Math.max(BALL_RADIUS, Math.min(state.width - BALL_RADIUS, ball.x)),
      y: Math.max(BALL_RADIUS, Math.min(state.height - BALL_RADIUS, ball.y)),
      inside: true,
      charged: false,
    });
    keepInside(state.edges, gate, BALL_RADIUS);
    ctx.emit('portal_open', { ballId: ball.id, eid: gate.eid, x: gate.x, y: gate.y });
    const mine = ownedGates(state, ball.id);
    if (mine.length > GATE_CAP) ctx.destroyEntity(mine[0], { silent: true });
  }
}

/** 推进 owner 自己的光束一个 tick：命中结算 + 生命递减 + 过期清理。 */
function advanceBeams(ctx, owner) {
  const beams = ctx.state.entities.beams.filter((beam) => beam.ownerId === owner.id);
  for (const beam of beams.reverse()) {
    const dx = beam.zx - beam.ax;
    const dy = beam.zy - beam.ay;
    for (const target of ctx.state.balls) {
      // 光束命中反伤盾后主人可能阵亡，其光束已随阵亡清理。
      if (!isLiving(owner)) return;
      if (!isLiving(target) || target === owner || beam.hitIds[target.id]) continue;
      // 球心到门间线段的投影参数（等价基线 clamp01 点积投影）
      const k = Math.max(
        0,
        Math.min(1, ((target.x - beam.ax) * dx + (target.y - beam.ay) * dy) / (dx * dx + dy * dy || 1)),
      );
      if ((target.x - beam.ax - dx * k) ** 2 + (target.y - beam.ay - dy * k) ** 2 > BEAM_HIT_RANGE ** 2) {
        continue;
      }
      beam.hitIds[target.id] = true;
      ctx.applyDamage(target, BEAM_DAMAGE + beam.bonus, { source: owner, reportHit: true, kind: 'portal_beam' });
    }
    beam.leftTicks -= 1;
    if (beam.leftTicks <= 0) ctx.destroyEntity(beam, { silent: true });
  }
}

export const portalPlugin = {
  roleKey: 'portal',
  initRoleState(ball) {
    // 防御式：同时原地写入并返回同一对象（当前 spawnBalls 丢弃返回值，范例插件均为 return 风格）
    ball.roleState = {};
    return ball.roleState;
  },
  onTick(ball, ctx) {
    // 冻结时暂停开门/共鸣/传送（等价基线 portals() 的 !b.frozen 条件）；
    // 光束推进不受影响（等价基线 beams 循环无条件执行）。
    if (ball.frozenTicks <= 0) {
      warpGates(ball, ctx);
    }
    advanceBeams(ctx, ball);
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball, ctx) {
    ctx.clearOwned('beams', ball.id);
  },
  getTelemetry(ball, ctx) {
    return {
      kind: 'portal',
      gateCount: ownedGates(ctx.state, ball.id).length,
      nextGateSeconds: 3 - (Math.floor(ctx.tick / 120) % 3),
    };
  },
  tickOrder: 40,
};
