// 引擎角色插件上下文（阶段 2.1 引擎内核）。
// MatchEngine 构造并注入 ctx；插件经 ctx 读写状态、发射事件、增删实体、结算伤害。
// ctx 不持有跨 tick 的私有数据（全部落在本实例 state 上，可序列化）。
import { BALL_RADIUS } from '../config/constants.js';
import { HASTE_COOLDOWN_STEP } from '../config/items.js';
import { createEvent, DEPLOYABLE_ENTITY_KINDS } from '../protocol/events.js';
import { ENTITY_COLLECTIONS } from '../protocol/snapshot.js';
import { isAlly } from './rules/targeting.js';
import {
  applyDamage,
  applyImpact,
  applyPiercingDamage,
  healBall,
  releaseGrapple,
  separateBalls,
} from './rules/damage.js';

/** 场地实体集合 → 可摧毁部署物种类（deployable_destroyed.entityKind）。 */
const COLLECTION_DEPLOYABLE_KIND = {
  portals: 'portal',
  thorns: 'thorn',
  walls: 'wall',
  mirrors: 'mirror',
};

/** 由集合与记录推断部署物种类（missiles 里的工蜂 kind: 'bee'）。 */
export function entityKindOf(collection, record) {
  if (collection === 'missiles') return record.kind === 'bee' ? 'bee' : null;
  return COLLECTION_DEPLOYABLE_KIND[collection] ?? null;
}

/**
 * 构造插件上下文。pendingEvents 为引擎事件队列（drainEvents 消费）。
 */
export function createContext(state, pendingEvents) {
  const ctx = {
    get state() {
      return state;
    },
    get rng() {
      return state.rng;
    },
    get tick() {
      return state.tick;
    },
    /** 追加一条协议事件（tick 自动注入；payload 必须满足 EVENT_PAYLOAD_FIELDS）。 */
    emit(type, payload = {}) {
      pendingEvents.push(createEvent(type, { ...payload, tick: state.tick }));
    },
    /** 按球 id 查找球体；不存在返回 null。 */
    ballById(id) {
      return state.balls.find((ball) => ball.id === id) ?? null;
    },
    /**
     * 登记场地实体：分配 eid 与出生/寿命元数据，返回记录本身。
     * fields 为纯数值/布尔/字符串/数值数组字段（严禁对象引用与函数）。
     */
    spawnEntity(collection, fields, life = Number.MAX_SAFE_INTEGER) {
      if (!ENTITY_COLLECTIONS.includes(collection)) {
        throw new TypeError(`unknown entity collection "${collection}"`);
      }
      const owner = fields.ownerId != null ? ctx.ballById(fields.ownerId) : null;
      const record = {
        eid: state.nextEid,
        ownerId: fields.ownerId ?? null,
        ownerSlotIndex: fields.ownerSlotIndex ?? owner?.slotIndex ?? 0,
        born: fields.born ?? state.tick,
        life: fields.life ?? life,
        ...fields,
      };
      state.nextEid += 1;
      state.entities[collection].push(record);
      return record;
    },
    /**
     * 移除场地实体（按 eid 定位所在集合）。
     * 非静默模式下，可摧毁部署物会发射 deployable_destroyed。
     */
    destroyEntity(record, opts = {}) {
      const { destroyerId = null, silent = false, x = record.x, y = record.y } = opts;
      for (const collection of ENTITY_COLLECTIONS) {
        const records = state.entities[collection];
        const index = records.indexOf(record);
        if (index === -1) continue;
        records.splice(index, 1);
        const kind = entityKindOf(collection, record);
        if (kind && DEPLOYABLE_ENTITY_KINDS.includes(kind) && !silent) {
          ctx.emit('deployable_destroyed', {
            eid: record.eid,
            entityKind: kind,
            ownerId: record.ownerId,
            destroyerId,
            x,
            y,
          });
        }
        return true;
      }
      return false;
    },
    /** 移除由主人逐帧维护的短时实体，不触发被击毁效果。 */
    clearOwned(collection, ownerId, kind) {
      const records = state.entities[collection];
      for (let i = records.length - 1; i >= 0; i--) {
        if (records[i].ownerId === ownerId && (!kind || records[i].kind === kind)) {
          records.splice(i, 1);
        }
      }
    },
    /** 伤害通道族（详见 rules/damage.js）。 */
    applyDamage(target, amount, opts) {
      return applyDamage(ctx, target, amount, opts);
    },
    applyImpact(target, amount, source, opts) {
      return applyImpact(ctx, target, amount, source, opts);
    },
    applyPiercingDamage(target, amount, opts) {
      return applyPiercingDamage(ctx, target, amount, opts);
    },
    heal(ball, amount, sourceKind) {
      return healBall(ctx, ball, amount, sourceKind);
    },
    /** 等价基线 hit(p, t, n, shared)：施法者存活检查 + impact 通道，返回目标损失生命。 */
    hit(source, target, amount, opts = {}) {
      if (!source.alive || source.hp <= 0 || !target.alive || target.hp <= 0) return 0;
      const before = target.hp;
      applyImpact(ctx, target, amount, source, opts);
      return Math.max(0, before - target.hp);
    },
    emitBlast(source, at, radius, variant, impactPower = 4) {
      ctx.emit('area_blast', {
        ownerId: source.id, roleKey: source.roleKey, x: at.x, y: at.y,
        radius, variant, durationTicks: 48, impactPower,
      });
    },
    /** 等价基线 blast(p, a, r, n)：对半径内全部存活敌人结算 impact 伤害。 */
    blast(source, at, radius, amount, { variant, ...opts } = {}) {
      ctx.emitBlast(source, at, radius, variant ?? opts.kind);
      let total = 0;
      for (const target of state.balls) {
        if (target === source || !target.alive) continue;
        if (isAlly(source, target)) continue;
        if (Math.hypot(target.x - at.x, target.y - at.y) <= radius + BALL_RADIUS) {
          total += ctx.hit(source, target, amount, opts);
        }
      }
      return total;
    },
    /** 本 tick 的冷却推进量：平时为 1，拾取疾速道具期间加倍。 */
    cooldownStep(ball) {
      return ball.hasteUntil > state.tick ? HASTE_COOLDOWN_STEP : 1;
    },
    /** 等价基线 ready(p, period)：被咬合/冻结时冷却暂停；就绪时清零并返回 true。 */
    ready(ball, period) {
      if (ball.grappledById != null || ball.frozenTicks > 0) return false;
      ball.roleState.age = (ball.roleState.age ?? 0) + ctx.cooldownStep(ball);
      if (ball.roleState.age < period) return false;
      ball.roleState.age = 0;
      return true;
    },
    /**
     * 等价基线 launch(p, a, angle, n, kind, speed, life, target)：
     * 登记一枚通用投射物（shards 集合，由管线 fly 推进）。
     */
    launchShard(owner, from, angle, spec = {}) {
      const speed = spec.speed ?? 445;
      const life = spec.life ?? 210;
      return ctx.spawnEntity('shards', {
        kind: spec.kind,
        ownerId: owner.id,
        x: from.x,
        y: from.y,
        vx: (Math.cos(angle) * speed) / 120,
        vy: (Math.sin(angle) * speed) / 120,
        n: spec.n ?? 0,
        targetId: spec.targetId ?? null,
        lifeTicks: life,
      }, life);
    },
    /** 施法时间戳（等价基线 cast 的 k.last = clock()，供 telemetry 读取）。 */
    cast(ball) {
      ball.roleState.lastAt = state.tick;
    },
    /** 释放咬合（等价基线 release）。 */
    releaseGrapple(ball) {
      releaseGrapple(ctx, ball);
    },
    /** 两球弹开（等价基线 free）。 */
    separateBalls(a, b) {
      separateBalls(ctx, a, b);
    },
    /** 附着电火花（引擎级状态，快照 sparkTicks 镜像）。 */
    attachSpark(ball, owner, damage, durationTicks) {
      ball.spark = {
        ownerBallId: owner.id,
        damage,
        endTick: state.tick + durationTicks,
      };
    },
    /** 施加击退（御风阵风；快照 pushTicks 镜像）。 */
    knockback(ball, owner, slamDamage, durationTicks) {
      ball.push = {
        ownerBallId: owner.id,
        slamDamage,
        untilTick: state.tick + durationTicks,
      };
    },
    /** 确定性随机整数 [0, n)。 */
    randomInt(n) {
      return Math.floor(state.rng.next() * n);
    },
    /** 确定性随机抽取数组元素；空数组返回 null。 */
    pickRandom(list) {
      if (!list.length) return null;
      return list[ctx.randomInt(list.length)];
    },
  };
  return ctx;
}
