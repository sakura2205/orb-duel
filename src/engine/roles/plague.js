// 瘟疫（plague）引擎插件：感染侵蚀与接触传播。
// 预判一团毒雾，另两团随机落位。毒雾成熟后接触才会感染。
import { keepInside } from '../rules/arena.js';
import { landingPoint } from '../rules/ballistics.js';
import { dist } from '../rules/targeting.js';
// 感染持续 5 秒，每秒扣 3 血，变异后扣 4 血。感染者与其他敌球接触时
// 传播感染（第三方传播，等价基线 onContact）。感染表为施法者 roleState.hits
//（plain object），快照汇总存活来源的 plagueTicks。
// 契约 helper：模块级导出 infect 与 processContactSpread（碰撞管线调用）。
const INFECTION_TICKS = 600;
const SPREAD_COOLDOWN_TICKS = 660;
const TICK_DAMAGE_SINGLE = 3;
const TICK_DAMAGE_MUTATED = 4;

/** 感染登记（等价基线 infect(p, t)）：目标存活且未感染时写入感染表。 */
export function infect(ctx, p, t) {
  if (!t || t.factionId === p.factionId || p.roleState.hits[t.id] != null) return;
  const tick = ctx.tick;
  p.roleState.hits[t.id] = tick + INFECTION_TICKS;
  const count = Object.keys(p.roleState.hits).length;
  const damagePerSecond = count > 1 ? TICK_DAMAGE_MUTATED : TICK_DAMAGE_SINGLE;
  p.roleState.lastAt = tick;
  // 与基线一致，仅第二名感染者触发变异；同一目标只播放一次施法。
  const hit = { sourceId: p.id, targetId: t.id, damagePerSecond };
  if (count === 2) {
    ctx.emit('plague_mutate', { ...hit, infectedCount: count });
  } else {
    ctx.emit('plague_infect', { ...hit, durationTicks: INFECTION_TICKS });
  }
}

/**
 * 接触传播（等价基线 onContact 前半；碰撞管线在穿盾削伤后调用）：
 * 任意存活瘟疫球，其感染者参与接触（a/b）时把感染传给另一方。
 */
export function processContactSpread(ctx, a, b) {
  for (const p of ctx.state.balls) {
    if (p.roleKey !== 'plague' || !p.alive) continue;
    const hits = p.roleState.hits;
    if (hits[a.id] != null) infect(ctx, p, b);
    else if (hits[b.id] != null) infect(ctx, p, a);
  }
}

export const plaguePlugin = {
  roleKey: 'plague',
  initRoleState() {
    return { clouds: [], hits: {}, age: 0, lastAt: -1 };
  },
  onTick(ball, ctx) {
    const { state } = ctx;
    const tick = ctx.tick;
    const rs = ball.roleState;
    if (ctx.ready(ball, SPREAD_COOLDOWN_TICKS)) {
      const enemies = state.balls.filter(t => t.alive && t.factionId !== ball.factionId);
      const fresh = enemies.filter(t => !rs.hits[t.id]);
      const targets = fresh.length ? fresh : enemies;
      const randomPoint = () => {
        const point = {
          x: 45 + ctx.rng.next() * (state.width - 90),
          y: 45 + ctx.rng.next() * (state.height - 90),
        };
        keepInside(state.edges, point, 45);
        return point;
      };
      const first = targets.length ? landingPoint(ctx, ctx.pickRandom(targets), 0.6) : randomPoint();
      rs.clouds = [first, randomPoint(), randomPoint()].map(p => ({ ...p, r: 85, warm: 66, left: 360 }));
    }
    for (const fog of rs.clouds ?? []) {
      if (fog.warm > 0) { fog.warm--; continue; }
      for (const t of state.balls) {
        if (t.alive && dist(t, fog) <= fog.r) infect(ctx, ball, t);
      }
      fog.left--;
    }
    if (rs.clouds?.[0]?.left === 0) rs.clouds = [];
    // 侵蚀结算：剩余每 120 tick 掉血；到期或目标阵亡移除
    const infectedIds = Object.keys(rs.hits);
    const count = infectedIds.length;
    for (const idKey of infectedIds) {
      const targetId = Number(idKey);
      const end = rs.hits[idKey];
      const target = ctx.ballById(targetId);
      if (!target || !target.alive || target.hp <= 0) {
        delete rs.hits[idKey];
        continue;
      }
      const remaining = end - tick;
      if (remaining % 120 === 0 && remaining < INFECTION_TICKS) {
        ctx.hit(ball, target, count > 1 ? TICK_DAMAGE_MUTATED : TICK_DAMAGE_SINGLE, { kind: 'plague_tick' });
      }
      if (remaining <= 0) {
        delete rs.hits[idKey];
      }
    }
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.hits = {};
  },
  getTelemetry(ball) {
    const rs = ball.roleState;
    return {
      kind: 'plague',
      infectedCount: Object.keys(rs.hits).length,
      spreadTicksRemaining: Math.max(0, SPREAD_COOLDOWN_TICKS - (rs.age ?? 0)),
    };
  },
  tickOrder: 170,
};
