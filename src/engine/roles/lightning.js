// 预判落雷，只有落点内有敌球时才从最近的命中者逐跳传导。
import { landingPoint } from '../rules/ballistics.js';
import { applyDamage, releaseGrapple } from '../rules/damage.js';

const CAPACITY = 6;
const STORM_TIME = 900;
const VOLTS = 14;
const CHAIN_DAMAGE = 10;
const SPARK_DAMAGE = 8;
const SPARK_LIFE_TICKS = 420;
const SPARK_EXPIRE_RELIEF = 2;

/**
 * 引爆一枚电火花（等价基线 detonate(b)）。
 * @param {string} cause 'wall'（撞墙触发，全额伤害）| 'expire'（到期/施法者阵亡，减 2）。
 */
export function detonateSpark(ctx, ball, cause) {
  const spark = ball.spark;
  if (!spark) return;
  ball.spark = null;
  const wallTriggered = cause === 'wall';
  const owner = ctx.ballById(spark.ownerBallId);
  // 目标或施法者已阵亡：火花哑火（等价基线 hp 检查）
  if (!ball.alive || ball.hp <= 0 || !owner || !owner.alive || owner.hp <= 0) return;
  const damage = spark.damage - (wallTriggered ? 0 : SPARK_EXPIRE_RELIEF);
  const dealt = applyDamage(ctx, ball, damage, { source: owner, kind: 'lightning_spark' });
  ctx.emit('lightning_spark_detonate', {
    ownerId: owner.id,
    ballId: ball.id,
    damage: dealt,
    wallTriggered,
    x: ball.x,
    y: ball.y,
  });
  if ((!ball.alive || ball.hp <= 0) && (ball.grappleTargetId != null || ball.grappledById != null)) {
    releaseGrapple(ctx, ball);
  }
}

/** 全局相位 20（等价基线 step 内联火花循环）：到期或施法者阵亡即引爆。 */
export function processSparks(ctx) {
  const tick = ctx.tick;
  for (const ball of ctx.state.balls) {
    if (!ball.spark) continue;
    const owner = ctx.ballById(ball.spark.ownerBallId);
    if (!owner || !owner.alive || tick >= ball.spark.endTick) {
      detonateSpark(ctx, ball, 'expire');
    }
  }
}

export const lightningPlugin = {
  roleKey: 'lightning',
  initRoleState() {
    return { storm: 0, n: 0, lastAt: -1 };
  },
  onTick(ball, ctx) {
    const rs = ball.roleState;
    if (ball.frozenTicks <= 0) {
      rs.storm = Math.min(STORM_TIME, rs.storm + ctx.cooldownStep(ball));
      rs.n = Math.floor((rs.storm * CAPACITY) / STORM_TIME);
    }
    const enemies = () => ctx.state.balls.filter(t => t.alive && t.factionId !== ball.factionId);
    if (!rs.warning) {
      if (ball.frozenTicks > 0 || ball.grappledById != null || rs.storm < STORM_TIME) return;
      const target = enemies().sort((a,b) => Math.hypot(a.x-ball.x,a.y-ball.y) - Math.hypot(b.x-ball.x,b.y-ball.y))[0];
      if (!target) return;
      rs.warning = { ...landingPoint(ctx, target, 0.42), r: 86, left: 54 };
      rs.storm = rs.n = 0;
      return;
    }
    const point = rs.warning;
    if (--point.left > 0) return;
    rs.warning = null;
    rs.lastAt = ctx.tick;
    const candidates = enemies();
    const targets = [];
    let start = point;
    while (candidates.length) {
      const distance = t => Math.hypot(t.x - start.x, t.y - start.y);
      candidates.sort((a,b) => distance(a) - distance(b));
      if (distance(candidates[0]) > (targets.length ? 245 : point.r)) break;
      start = candidates.shift();
      targets.push(start);
    }
    const hops = [];
    let primary;
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      if (!ball.alive || ball.hp <= 0 || !target.alive || target.hp <= 0) break;
      const shieldRatioDamage = Math.floor((target.shield * 3) / 8);
      // 主目标附着电火花（已有火花不覆盖，期限不变）
      if (i === 0 && !target.spark) {
        ctx.attachSpark(target, ball, SPARK_DAMAGE, SPARK_LIFE_TICKS);
      }
      const dealt = applyDamage(ctx, target, (i === 0 ? VOLTS : CHAIN_DAMAGE) + shieldRatioDamage, {
        source: ball,
        kind: 'lightning_strike',
      });
      hops.push(target.id);
      if (i === 0) primary = { targetId: target.id, damage: dealt, shieldRatioDamage };
      // 施法者或受击者阵亡 → 链中断（等价基线循环尾部 break）
      if (!ball.alive || ball.hp <= 0 || !target.alive || target.hp <= 0) break;
    }
    if (primary) ctx.emit('lightning_strike', { ballId: ball.id, ...primary, hops, seed: ctx.tick });
  },
  onWallBounce(ball) {
    return ball.roleState.n;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated() {},
  getTelemetry(ball) {
    return {
      kind: 'lightning',
      strikeTicksRemaining: Math.max(0, STORM_TIME - (ball.roleState.storm ?? 0)),
    };
  },
  tickOrder: 70,
};
