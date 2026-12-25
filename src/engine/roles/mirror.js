// 镜像师（mirror）引擎插件：中心对称镜像、伤害记忆复刻、换位减伤与碎镜。
// 等价基线 src/skills/expansion/mirror.js + src/skills/expansion/defense.js lose() 的
// v15 分支：720 tick 冷却生成中心对称镜像（480 tick 生命，位置每 tick 跟随 W-x/H-y）；
// 施法时若持有伤害记忆（任意来源技能伤害在受击链上无条件记录，等价基线 lose 无条件
// k.memory 赋值）则复刻最近存活球：伤害 min(14, 5 + ceil(记忆伤 × 0.6))，并按来源角色
// 的 mirrorTag 五桶附加效果（restore 回实际伤 / shield +5 盾 / slow 减速 210 /
// reverse 反向 + 踏浪 120 / glass 从镜像射玻璃片）；复刻后记忆清空（无目标时保留）。
// 换位：镜像在场 && 未换位过 && 未被咬 && 未冻结 && 40%（短路与基线一致，rng 仅在
// 前序条件全成立时消耗）→ 与镜像互换位置、trail 清空、伤害 ceil(×0.5)；swapped 仅在
// 新镜像生成时重置。镜像到期或被任意存活球贴近（<54）打碎时向最近球方向射出
// 8 枚玻璃碎片（kind 'glass' n=7，460 速 140 命；同波对同一球防重由管线 fly 写
// roleState.glassHits）。契约：纯插件钩子（碎片推进/防重由管线 fly 承载）。
import { ROLE_BY_KEY } from '../../config/catalog.js';
import { BALL_RADIUS } from '../../config/constants.js';
import { keepInside } from '../rules/arena.js';
import { othersOf } from '../rules/targeting.js';

const CAST_PERIOD_TICKS = 720;
const MIRROR_LIFE_TICKS = 480;
const MIMIC_BASE_DAMAGE = 5;
const MIMIC_SCALE = 0.6;
const MIMIC_DAMAGE_CAP = 14;
const MIMIC_SHIELD_BONUS = 5;
const MIMIC_SLOW_TICKS = 210;
const MIMIC_REVERSE_SURF_TICKS = 120;
const MIMIC_GLASS_DAMAGE = 4;
const SWAP_CHANCE = 0.4;
const SWAP_DAMAGE_RATIO = 0.5;
const SHATTER_TOUCH_RADIUS = 54;
const SHATTER_SHARD_COUNT = 8;
const SHATTER_SHARD_DAMAGE = 7;
const SHATTER_SHARD_SPEED = 460;
const SHATTER_SHARD_LIFE_TICKS = 140;

/** 本球当前镜像实体（按 roleState.mirrorEid 解引；不存在返回 null）。 */
function currentMirror(ctx, ball) {
  const eid = ball.roleState.mirrorEid;
  if (eid == null) return null;
  return ctx.state.entities.mirrors.find((record) => record.eid === eid) ?? null;
}

/** 最近存活球（含友军，等价基线 nearest = 全部其他存活球按距 from 升序）。 */
function nearestOther(ball, state, from) {
  return othersOf(ball, state)
    .sort((a, c) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(c.x - from.x, c.y - from.y))[0]
    ?? null;
}

/** 复刻桶：来源角色 mirrorTag（restore/shield/slow/reverse/glass/none）。 */
function mirrorTagOf(sourceRoleKey) {
  return ROLE_BY_KEY[sourceRoleKey]?.mirrorTag ?? 'none';
}

/** 复刻命中（等价基线施法块 t && m 分支：先结算伤害，再按桶附加效果）。 */
function mimic(ctx, ball, mirror, target, memory) {
  const tick = ctx.tick;
  const damage = Math.min(MIMIC_DAMAGE_CAP, MIMIC_BASE_DAMAGE + Math.ceil(memory.n * MIMIC_SCALE));
  const dealt = ctx.hit(ball, target, damage, { kind: 'mirror_mimic' });
  switch (mirrorTagOf(memory.sourceRoleKey)) {
    case 'restore':
      // 复刻吸血：按实际损失回血（等价基线 restore(p, n)）
      ctx.heal(ball, dealt, 'mirror_mimic');
      break;
    case 'shield':
      ball.shield += MIMIC_SHIELD_BONUS;
      break;
    case 'slow':
      target.slowUntil = tick + MIMIC_SLOW_TICKS;
      break;
    case 'reverse':
      target.vx *= -1;
      target.vy *= -1;
      target.surfUntil = tick + MIMIC_REVERSE_SURF_TICKS;
      break;
    case 'glass':
      ctx.launchShard(ball, mirror, Math.atan2(target.y - mirror.y, target.x - mirror.x), {
        kind: 'glass',
        n: MIMIC_GLASS_DAMAGE,
      });
      break;
    default:
      break;
  }
}

/** 镜像破碎：8 枚玻璃碎片 + shatter 事件 + 部署物移除（等价基线碎镜分支）。 */
function shatter(ctx, ball, mirror) {
  const target = nearestOther(ball, ctx.state, mirror);
  const dir = target ? Math.atan2(target.y - mirror.y, target.x - mirror.x) : 0;
  for (let i = 0; i < SHATTER_SHARD_COUNT; i++) {
    ctx.launchShard(ball, mirror, dir + (i * Math.PI) / 4, {
      kind: 'glass',
      n: SHATTER_SHARD_DAMAGE,
      speed: SHATTER_SHARD_SPEED,
      life: SHATTER_SHARD_LIFE_TICKS,
    });
  }
  ctx.emit('mirror_shatter', {
    ballId: ball.id,
    eid: mirror.eid,
    shardCount: SHATTER_SHARD_COUNT,
    x: mirror.x,
    y: mirror.y,
  });
  ctx.cast(ball);
  ctx.destroyEntity(mirror);
  ball.roleState.mirrorEid = null;
}

export const mirrorPlugin = {
  roleKey: 'mirror',
  // glassHits 必须预置：管线 fly 的碎镜防重直接读写 roleState.glassHits[targetId]
  initRoleState() {
    return { age: 0, lastAt: -1, mirrorEid: null, swapped: false, memory: null, glassHits: {} };
  },
  onBeforeDamage(ball, hit, ctx) {
    // 等价基线 lose() 首部守卫：0 伤（含护盾全额吸收）/无来源/自伤不记账、不换位
    if (!hit.amount || hit.sourceId == null || hit.sourceId === ball.id) return undefined;
    const rs = ball.roleState;
    // 记忆无条件记录（换位与否均记录，等价基线 k.memory 赋值）
    rs.memory = { sourceRoleKey: hit.sourceRoleKey, n: hit.amount };
    const mirror = currentMirror(ctx, ball);
    // 换位条件短路与基线逐项一致：镜像在场 → 未换位 → 未被咬 → 未冻结 → 40%；
    // ctx.rng.next() 仅在全部前序条件成立时消耗（确定性等价）
    if (
      mirror
      && !rs.swapped
      && ball.grappledById == null
      && ball.frozenTicks <= 0
      && ctx.rng.next() < SWAP_CHANCE
    ) {
      rs.swapped = true;
      const fromX = ball.x;
      const fromY = ball.y;
      const toX = mirror.x;
      const toY = mirror.y;
      ctx.emit('mirror_swap', {
        ballId: ball.id,
        fromX,
        fromY,
        toX,
        toY,
        damageReductionRatio: SWAP_DAMAGE_RATIO,
      });
      mirror.x = fromX;
      mirror.y = fromY;
      ball.x = toX;
      ball.y = toY;
      ball.trail = [];
      return { amount: Math.ceil(hit.amount * SWAP_DAMAGE_RATIO) };
    }
    return undefined;
  },
  onTick(ball, ctx) {
    const { state } = ctx;
    const tick = state.tick;
    const rs = ball.roleState;
    // ① 施法：生成中心对称镜像并尝试复刻（等价基线 ready(720)，冻结/咬合暂停）
    if (ctx.ready(ball, CAST_PERIOD_TICKS)) {
      ctx.cast(ball);
      const mirror = ctx.spawnEntity('mirrors', {
        kind: 'mirror',
        ownerId: ball.id,
        x: state.width - ball.x,
        y: state.height - ball.y,
        endTick: tick + MIRROR_LIFE_TICKS,
      }, MIRROR_LIFE_TICKS);
      keepInside(state.edges, mirror, BALL_RADIUS);
      rs.mirrorEid = mirror.eid;
      rs.swapped = false;
      const target = nearestOther(ball, state, ball);
      ctx.emit('mirror_summon', {
        ballId: ball.id,
        eid: mirror.eid,
        durationTicks: MIRROR_LIFE_TICKS,
        mimicRoleKey: rs.memory ? rs.memory.sourceRoleKey : null,
        targetId: target && rs.memory ? target.id : null,
      });
      if (target && rs.memory) {
        mimic(ctx, ball, mirror, target, rs.memory);
        rs.memory = null;
      }
    }
    // ② 镜像跟随与破碎（无镜像整段跳过，等价基线 k.image 判空）
    const mirror = currentMirror(ctx, ball);
    if (!mirror) return;
    mirror.x = state.width - ball.x;
    mirror.y = state.height - ball.y;
    keepInside(state.edges, mirror, BALL_RADIUS);
    // 到期或被任意存活球贴近打碎（含友军，等价基线 game.balls.some 分支）
    const shattered = tick >= mirror.endTick
      || othersOf(ball, state).some(
        (t) => Math.hypot(t.x - mirror.x, t.y - mirror.y) < SHATTER_TOUCH_RADIUS,
      );
    if (shattered) shatter(ctx, ball, mirror);
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onAfterDamage() {},
  onEliminated() {},
  getTelemetry(ball, ctx) {
    const rs = ball.roleState;
    return {
      kind: 'mirror',
      mirrorActive: currentMirror(ctx, ball) != null,
      castTicksRemaining: Math.max(0, CAST_PERIOD_TICKS - (rs.age ?? 0)),
    };
  },
  tickOrder: 150,
};
