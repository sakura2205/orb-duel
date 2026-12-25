// 伤害管线规则（阶段 2.1 引擎内核）。
// 严格等价复刻基线 src/core/damage.js hurt()/lose() 与 src/skills/expansion/defense.js lose()：
// 无敌偏转 → 壁垒格挡（44 tick 窗口减 2）→ 护盾吸收 → 镜像换位/狂战不屈（插件
// onBeforeDamage）→ 濒死接替 → 傀儡延迟传伤 → 吸血回血 → 破盾反伤（>120 距离 75%）。
import {
  BLOOD_RESERVE_MAX,
  PARRY_DAMAGE_REDUCTION,
  PARRY_MIN_DAMAGE,
  SHATTER,
  SHIELD_BREAK_COUNTER_BONUS,
  SHIELD_BREAK_COUNTER_BONUS_CAP,
  SHIELD_BREAK_COUNTER_RANGE,
  SHIELD_BREAK_COUNTER_RANGE_SCALE,
} from '../../config/balance.js';
import { SHIELD_PARRY_TICKS } from '../../config/constants.js';
import { POWER_DAMAGE_SCALE } from '../../config/items.js';
import { DEPLOYABLE_ENTITY_KINDS } from '../../protocol/events.js';
import { dist, isAlly } from './targeting.js';
import { interceptParasiteHeal } from '../roles/parasite.js';

function furyActive(ctx, ball) {
  return ball.furyUntil > ctx.state.tick;
}

/**
 * 统一伤害入口（技能通道）。等价基线 hurt(b, n, heal, source, shared)。
 * @returns {number} 实际造成的目标生命损失（0 表示无损失）。
 */
export function applyDamage(ctx, target, amount, opts = {}) {
  return hurt(ctx, target, amount, opts);
}

/**
 * 技能 impact 通道（无吸血源），等价基线 applyImpact(b, amount, owner, shared)。
 * @returns {number} 实际造成的目标生命损失。
 */
export function applyImpact(ctx, target, amount, source, opts = {}) {
  return hurt(ctx, target, amount, { ...opts, source });
}

/**
 * 穿盾通道（体碰基础摩擦 / 基础碰撞），等价基线直接调用 lose(x, n)：
 * 不经格挡与护盾吸收，但保留不屈、接替与傀儡传导。
 * @returns {number} 实际造成的目标生命损失。
 */
export function applyPiercingDamage(ctx, target, amount, opts = {}) {
  return hurt(ctx, target, amount, { ...opts, pierceShield: true });
}

/** 治疗通道（等价基线 restore(p, n)）：目标存活时回复，发出 heal 事件。 */
export function healBall(ctx, ball, amount, sourceKind) {
  if (!ball.alive || ball.hp <= 0 || amount <= 0) return 0;
  const effective = interceptParasiteHeal(ctx, ball, amount, sourceKind, healBall);
  if (effective <= 0) return 0;
  const healed = Math.min(ball.maxHp - ball.hp, effective);
  ball.hp += healed;
  if (healed > 0) {
    ctx.emit('heal', {
      tick: ctx.state.tick,
      ballId: ball.id,
      amount: healed,
      x: ball.x,
      y: ball.y,
      sourceKind,
    });
  }
  return healed;
}

function hurt(ctx, target, amount, opts) {
  const { state, emit } = ctx;
  const tick = state.tick;
  const source = opts.source ?? null;
  const healSource = opts.healSource ?? null;
  const kind = opts.kind ?? 'contact';
  const shared = opts.shared ?? false;
  const pierceShield = opts.pierceShield ?? false;
  const rawAmount = amount;

  // 已阵亡，或队友打来的：伤害无效（自伤照常结算）。
  if (!target.alive || target.hp <= 0) return 0;
  if (source && source !== target && isAlly(source, target)) return 0;
  // 技能命中独立于实际扣血。护盾全吸收和无敌偏转仍保留命中位置。
  if (opts.reportHit && amount > 0 && source) {
    emit('skill_hit', {
      sourceId: source.id, targetId: target.id, kind, x: target.x, y: target.y,
    });
  }
  if (furyActive(ctx, target)) {
    if (amount > 0) {
      emit('invulnerable_deflect', {
        tick,
        targetId: target.id,
        sourceId: source?.id ?? null,
        x: target.x,
        y: target.y,
      });
    }
    return 0;
  }
  if (!amount) return 0;

  let n = source?.powerUntil > tick ? Math.ceil(amount * POWER_DAMAGE_SCALE) : amount;
  let parried = 0;
  let broken = false;
  if (!pierceShield) {
    let block = Math.min(target.shield, n);
    if (block > 0) {
      if (
        target.roleKey === 'shield' &&
        tick - target.guardTick < SHIELD_PARRY_TICKS &&
        n > PARRY_MIN_DAMAGE
      ) {
        n = Math.max(0, n - PARRY_DAMAGE_REDUCTION);
        block = Math.min(target.shield, n);
        parried = PARRY_DAMAGE_REDUCTION;
        target.guardTick = -1;
      }
      target.blocks += 1;
      target.shield -= block;
      n -= block;
      target.blockAtTick = tick;
      broken = target.shield === 0;
      emit('shield_block', {
        tick,
        targetId: target.id,
        sourceId: source?.id ?? null,
        absorbed: block,
        parried,
        remaining: target.shield,
        x: target.x,
        y: target.y,
      });
    }
  }

  // 插件伤害前拦截（镜像换位/记忆捕获、狂战不屈）。
  const plugin = state.plugins[target.roleKey];
  const hitContext = {
    amount: n,
    rawAmount,
    sourceId: source?.id ?? null,
    sourceRoleKey: source?.roleKey ?? null,
    kind,
    shared,
    isPiercing: pierceShield,
  };
  const revised = plugin.onBeforeDamage(target, hitContext, ctx);
  if (revised && typeof revised.amount === 'number') n = revised.amount;
  n = Math.max(0, n);

  n = Math.min(n, target.hp);
  target.hp -= n;
  if (n > 0) {
    if (source?.id != null) target.lastKillerId = source.id;
    emit('damage', {
      tick,
      sourceId: source?.id ?? null,
      targetId: target.id,
      amount: n,
      rawAmount,
      kind,
      x: target.x,
      y: target.y,
      sourceRoleKey: source?.roleKey ?? null,
    });
  }

  // 插件伤害后钩子（分裂阈值裂变等可能在此改写 hp，必须先于濒死判定）。
  plugin.onAfterDamage(target, { ...hitContext, amount: n }, ctx);

  if (target.hp <= 0) {
    plugin.onEliminated(target, ctx);
    if (target.hp <= 0) finalizeDeath(ctx, target, source?.id ?? null);
  }

  // 傀儡延迟传伤（isTransferred 的 shared 伤害不再传导，防递归）。
  if (n > 0 && !shared && state.entities.links.length) {
    for (const link of state.entities.links) {
      if (link.until <= tick) continue;
      const ownerBall = ballById(state, link.ownerId);
      if (!ownerBall || !ownerBall.alive) continue;
      let otherId = null;
      if (target.id === link.aId) otherId = link.bId;
      else if (target.id === link.bId) otherId = link.aId;
      if (otherId == null || otherId === link.ownerId) continue;
      state.transfers.push({
        ownerBallId: link.ownerId,
        targetBallId: otherId,
        amount: Math.ceil(n * 0.4),
      });
    }
  }

  // 吸血（吸血鬼咬合通道）：实际伤害等量回血，溢出存血库。
  if (healSource && healSource.alive && healSource.hp > 0) {
    const healed = Math.min(n, healSource.maxHp - healSource.hp);
    healSource.reserve = Math.min(
      BLOOD_RESERVE_MAX,
      (healSource.reserve ?? 0) + n - healed,
    );
    healSource.hp += healed;
    if (healed > 0) {
      emit('heal', {
        tick,
        ballId: healSource.id,
        amount: healed,
        x: healSource.x,
        y: healSource.y,
        sourceKind: 'vampire_drain',
      });
    }
  }

  // 破盾反伤（仅壁垒；反伤不再归属来源，杜绝双壁垒互破递归）。
  if (broken && target.roleKey === 'shield') {
    target.breakAtTick = tick;
    const counter = SHATTER + SHIELD_BREAK_COUNTER_BONUS * Math.min(
      SHIELD_BREAK_COUNTER_BONUS_CAP,
      target.blocks - 1,
    );
    target.blocks = 0;
    emit('shield_break', {
      tick,
      targetId: target.id,
      sourceId: source?.id ?? null,
      targetX: source?.x ?? target.x,
      targetY: source?.y ?? target.y,
      counterDamage: counter,
      x: target.x,
      y: target.y,
    });
    if (target.hp > 0 && source && source.hp > 0) {
      const range = dist(source, target) > SHIELD_BREAK_COUNTER_RANGE
        ? Math.floor(counter * SHIELD_BREAK_COUNTER_RANGE_SCALE)
        : counter;
      hurt(ctx, source, range, { source: null, kind: 'shield_counter' });
    }
  }

  return n;
}

/** 阵亡收尾：标记死亡、发出事件、释放咬合、清理自有可摧毁部署物。 */
export function finalizeDeath(ctx, ball, killerId) {
  const { state, emit } = ctx;
  ball.alive = false;
  emit('ball_eliminated', {
    tick: state.tick,
    ballId: ball.id,
    killerId: killerId ?? ball.lastKillerId ?? null,
    factionId: ball.factionId,
    x: ball.x,
    y: ball.y,
  });
  if (ball.grappleTargetId != null || ball.grappledById != null) {
    releaseGrapple(ctx, ball);
  }
  purgeOwnedDeployables(ctx, ball, killerId ?? null);
}

/** 释放咬合（等价基线 release(a)）：解开双方抓取关系并弹开。 */
export function releaseGrapple(ctx, ball) {
  const { state } = ctx;
  let biter = null;
  let victim = null;
  if (ball.grappleTargetId != null) {
    biter = ball;
    victim = ballById(state, ball.grappleTargetId);
  } else if (ball.grappledById != null) {
    victim = ball;
    biter = ballById(state, ball.grappledById);
  }
  if (!biter || !victim) {
    ball.grappleTargetId = null;
    ball.grappledById = null;
    return;
  }
  biter.roleState.biting = false;
  biter.roleState.drainTicksLeft = 0;
  biter.grappleTargetId = null;
  victim.grappledById = null;
  separateBalls(ctx, biter, victim);
}

/** 弹开两球（等价基线 free(a, b)）：随机散布 ±0.6 弧度，互设 44 tick 锁定。 */
export function separateBalls(ctx, a, b) {
  const angle = Math.atan2(b.y - a.y, b.x - a.x) + (ctx.rng.next() - 0.5) * 1.2;
  a.vx = -320 * Math.cos(angle);
  a.vy = -320 * Math.sin(angle);
  b.vx = -a.vx;
  b.vy = -a.vy;
  a.lockUntil[b.id] = ctx.state.tick + 44;
  b.lockUntil[a.id] = ctx.state.tick + 44;
}

/** 清理阵亡球自有的可摧毁部署物（统一发射 deployable_destroyed）。 */
export function purgeOwnedDeployables(ctx, ball, destroyerId) {
  const kinds = DEPLOYABLE_ENTITY_KINDS;
  for (const collection of Object.keys(ctx.state.entities)) {
    const records = ctx.state.entities[collection];
    for (let i = records.length - 1; i >= 0; i--) {
      const record = records[i];
      if (record.ownerId === ball.id && kinds.includes(record.kind)) {
        records.splice(i, 1);
        if (record.kind === 'bee') continue;
        ctx.emit('deployable_destroyed', {
          tick: ctx.state.tick,
          eid: record.eid,
          entityKind: record.kind,
          ownerId: record.ownerId,
          destroyerId: destroyerId ?? null,
          x: record.x,
          y: record.y,
        });
      }
    }
  }
}

function ballById(state, id) {
  return state.balls.find((ball) => ball.id === id) ?? null;
}
