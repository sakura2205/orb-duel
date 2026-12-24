// 傀儡师（puppet）引擎插件：牵线连接与延迟传伤。
// 等价基线 src/skills/expansion/puppet.js + expansion/index.js threads() 步末结算
// （引擎侧传伤入队由 rules/damage.js 完成，条目 { ownerBallId, targetBallId, amount }）：
// 旋转丝线捕捉至多两枚敌球，仅捕到一枚时另一端为傀儡师自身。
// 线生命 480 tick，limit = min(场地对角 × 0.72, 两端距离 + 210)。任一端（含傀儡师）死亡
// 线静默消失；超限（dist > limit）断弦双端各 14 伤、自然到期收弦双端各 10 伤（均不含
// 傀儡师）。牵线实体记录落在 entities.links（LINK_SNAPSHOT_FIELDS 契约字段每 tick 刷新，
// dist/tensionRatio = 当前距离/张力比；until 为引擎伤害管线的存活判据）。
// 契约 helper：模块级导出 processThreads（全局相位 250，等价基线 threads()）——
// ① 维持/断线结算（基线 filter 期间旧数组仍完整可见，故断线伤害可经"正在断的线"与
//   本轮稍后断的线传导，快照遍历 + 步末统一摘除严格等价）；
// ② 结算 state.transfers 传伤队列（shared = true 绝不再传导；按基线 for..of 活数组语义
//   以活动索引遍历，结算中追加的条目同轮处理，队列最后清空）。
import { BALL_RADIUS } from '../../config/constants.js';
const PUPPET_CAST_COOLDOWN_TICKS = 600;
const PUPPET_LINK_LIFE_TICKS = 480;
const PUPPET_LIMIT_DIAGONAL_RATIO = 0.72;
const PUPPET_LIMIT_REACH_BONUS = 210;
const PUPPET_SNAP_DAMAGE = 14;
const PUPPET_EXPIRE_DAMAGE = 10;
const PUPPET_TRANSFER_RATIO = 0.4;

/** 从牵线快照解析传导链的入线端（受击端 = 非 targetBallId 的另一端）；未解析到回落为傀儡师。 */
function resolveRelayId(links, entry) {
  for (const link of links) {
    if (link.ownerId !== entry.ownerBallId) continue;
    if (link.aId === entry.targetBallId) return link.bId;
    if (link.bId === entry.targetBallId) return link.aId;
  }
  return entry.ownerBallId;
}

/**
 * 全局相位 250（等价基线 threads()，links/transfers 皆空时短路）：
 * ① 逐线裁决：任一端死亡 → 静默摘除；超限/到期 → 发 puppet_snap 事件并对双端
 *   （不含傀儡师）结算 snap 14 / 收弦 10 伤后摘除；存活线刷新 dist/tensionRatio/progress。
 * ② 逐条结算 transfers 队列：以傀儡师为源施加 shared = true 传伤并发射 puppet_transfer。
 */
export function processThreads(ctx) {
  const { state } = ctx;
  const tick = ctx.tick;
  const links = state.entities.links;
  if (!links.length && !state.transfers.length) return;
  // 快照遍历（等价基线 filter 语义：结算期间全部线仍可传导，摘除统一放到步末）
  const snapshot = links.slice();
  const removed = [];
  for (const link of snapshot) {
    const owner = ctx.ballById(link.ownerId);
    const a = ctx.ballById(link.aId);
    const b = ctx.ballById(link.bId);
    if (!owner || !a || !b || owner.hp <= 0 || a.hp <= 0 || b.hp <= 0) {
      removed.push(link);
      continue;
    }
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    const overstretched = distance > link.limit;
    if (!overstretched && link.until > tick) {
      link.dist = distance;
      link.tensionRatio = Math.min(1, distance / (link.limit || 1));
      link.progress = Math.min(1, (tick - link.born) / (link.life || 1));
      continue;
    }
    const snapDamage = overstretched ? PUPPET_SNAP_DAMAGE : PUPPET_EXPIRE_DAMAGE;
    ctx.emit('puppet_snap', {
      ballId: owner.id,
      aId: link.aId,
      bId: link.bId,
      overstretched,
      snapDamage,
    });
    for (const t of [a, b]) {
      if (t !== owner) ctx.hit(owner, t, snapDamage, { kind: 'puppet_snap' });
    }
    removed.push(link);
  }
  for (const link of removed) {
    const index = links.indexOf(link);
    if (index !== -1) links.splice(index, 1);
  }
  // 传伤队列：活动索引遍历（等价基线 for..of 活数组——结算中追加的条目同轮结算），
  // shared = true 保证传伤绝不再入队（防递归）；全部结算后清空队列。
  const transfers = state.transfers;
  for (let i = 0; i < transfers.length; i++) {
    const entry = transfers[i];
    const owner = ctx.ballById(entry.ownerBallId);
    const target = ctx.ballById(entry.targetBallId);
    if (!owner || !target) continue;
    const dealt = ctx.hit(owner, target, entry.amount, { shared: true, kind: 'puppet_transfer' });
    ctx.emit('puppet_transfer', {
      sourceId: owner.id,
      relayId: resolveRelayId(snapshot, entry),
      targetId: target.id,
      transferredDamage: dealt,
    });
  }
  transfers.length = 0;
}

export const puppetPlugin = {
  roleKey: 'puppet',
  initRoleState() {
    return { age: 0, lastAt: -1 };
  },
  onTick(ball, ctx) {
    const { state } = ctx;
    const rs = ball.roleState;
    if (ctx.ready(ball, PUPPET_CAST_COOLDOWN_TICKS)) {
      rs.sweep = { angle: ctx.rng.next() * Math.PI, sign: ctx.rng.next() < 0.5 ? 1 : -1,
        reach: 435, left: 180, ids: [] };
    }
    const sweep = rs.sweep;
    if (!sweep) return;
    sweep.angle += sweep.sign * Math.PI / 90;
    const dx = Math.cos(sweep.angle), dy = Math.sin(sweep.angle);
    sweep.ids = sweep.ids.filter(id => ctx.ballById(id)?.alive);
    for (const t of state.balls) {
      if (sweep.ids.length >= 2) break;
      if (!t.alive || t.factionId === ball.factionId || sweep.ids.includes(t.id)) continue;
      const x = t.x - ball.x, y = t.y - ball.y;
      const along = Math.min(sweep.reach, Math.max(-sweep.reach, x * dx + y * dy));
      if (Math.hypot(x - along * dx, y - along * dy) > BALL_RADIUS + 2) continue;
      sweep.ids.push(t.id);
    }
    sweep.left--;
    if (sweep.left > 0 && (sweep.ids.length < 2 || state.entities.links.some(link => link.ownerId === ball.id))) return;
    rs.sweep = null;
    if (!sweep.ids.length) return;
    const a = ctx.ballById(sweep.ids[0]);
    const b = sweep.ids.length > 1 ? ctx.ballById(sweep.ids[1]) : ball;
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    const limit = Math.min(
      Math.hypot(state.width, state.height) * PUPPET_LIMIT_DIAGONAL_RATIO,
      distance + PUPPET_LIMIT_REACH_BONUS,
    );
    const link = ctx.spawnEntity('links', {
      kind: 'link',
      ownerId: ball.id,
      aId: a.id,
      bId: b.id,
      limit,
      dist: distance,
      tensionRatio: Math.min(1, distance / (limit || 1)),
      until: ctx.tick + PUPPET_LINK_LIFE_TICKS,
      progress: 0,
    }, PUPPET_LINK_LIFE_TICKS);
    ctx.cast(ball);
    ctx.emit('puppet_link', {
      ballId: ball.id,
      aId: a.id,
      bId: b.id,
      eid: link.eid,
      durationTicks: PUPPET_LINK_LIFE_TICKS,
      transferRatio: PUPPET_TRANSFER_RATIO,
    });
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated() {},
  getTelemetry(ball) {
    return {
      kind: 'puppet',
      castTicksRemaining: Math.max(0, PUPPET_CAST_COOLDOWN_TICKS - (ball.roleState.age ?? 0)),
    };
  },
  tickOrder: 190,
};
