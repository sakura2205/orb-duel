// 场地实体管线（阶段 2.1 引擎内核）。
// fly() 等价复刻基线 step.js fly()：推进通用投射物（shards 集合），
// lance（霜法冰晶）与 missiles 中的 disc/bottle/bee 分别由 frost/magnet/brew/hive 插件在各自
// tick 相位驱动，此处一律跳过。基线的 rings 环属于纯视觉层，引擎不建模。
import { BALL_RADIUS } from '../../config/constants.js';
import { othersOf } from '../rules/targeting.js';
import { applyChill } from '../roles/frost.js';
import { applyImpact } from '../rules/damage.js';

/** 投射物命中判定外延（等价基线 R + 7）。 */
const PROJECTILE_HIT_PADDING = 7;

/** 投射物伤害通道映射（严格对应 protocol DAMAGE_KINDS）。 */
const SHARD_DAMAGE_KIND = {
  glass: 'mirror_shard',
  die: 'dice_shot',
  coin: 'dice_coin',
  crown: 'dice_coin',
  wisp: 'ghost_wisp',
  cell: 'split_orb',
};

/**
 * 推进全部通用投射物一个 tick（等价基线 fly，步末相位 260 调用）。
 * 顺序与基线一致：生命/主人检查 → 追踪重定向 → 位移 → 边界反弹 → 命中结算。
 */
export function fly(ctx) {
  const { state } = ctx;
  const shards = state.entities.shards;
  for (let i = shards.length - 1; i >= 0; i--) {
    const shard = shards[i];
    // 霜法冰晶由 frost 插件推进
    if (shard.kind === 'lance') continue;
    const owner = shard.ownerId != null ? ctx.ballById(shard.ownerId) : null;
    // 基线语义：生命每 pass 减 1，归零即消失；主人阵亡投射物立即消散
    if (!owner || !owner.alive || --shard.lifeTicks <= 0) {
      shards.splice(i, 1);
      continue;
    }
    // 灵火/飞胞：每 pass 追踪距主人最近的存活球（基线 nearest(s.p)：无阵营过滤，含友军）
    if (shard.released) {
      const target = ctx.ballById(shard.targetId);
      if (!target?.alive) {
        shards.splice(i, 1);
        continue;
      }
      const angle = Math.atan2(target.y - shard.y, target.x - shard.x);
      shard.vx = 6 * Math.cos(angle);
      shard.vy = 6 * Math.sin(angle);
    } else if (shard.kind === 'wisp' || shard.kind === 'cell') {
      let target = null;
      let best = Infinity;
      for (const candidate of othersOf(owner, state)) {
        const d = Math.hypot(candidate.x - owner.x, candidate.y - owner.y);
        if (d < best) {
          best = d;
          target = candidate;
        }
      }
      if (target) {
        const angle = Math.atan2(target.y - shard.y, target.x - shard.x);
        shard.vx = 5 * Math.cos(angle);
        shard.vy = 5 * Math.sin(angle);
      }
    }
    // 骰王金币（crown 型）：目标死亡即消失；发射 7 tick 后开始追踪目标（速度 6/tick）
    if (shard.kind === 'crown') {
      const target = shard.targetId != null ? ctx.ballById(shard.targetId) : null;
      if (!target || !target.alive) {
        shards.splice(i, 1);
        continue;
      }
      if (state.tick - shard.born >= 7) {
        const angle = Math.atan2(target.y - shard.y, target.x - shard.x);
        shard.vx = 6 * Math.cos(angle);
        shard.vy = 6 * Math.sin(angle);
      }
    }
    // 位移（vx/vy 为每 tick 位移增量）与边界反弹
    shard.x += shard.vx;
    shard.y += shard.vy;
    if (shard.x < 0 || shard.x > state.width) shard.vx *= -1;
    if (shard.y < 0 || shard.y > state.height) shard.vy *= -1;
    // 命中结算：crown 型锁定 targetId，其余命中任意非主人存活球
    for (const ball of state.balls) {
      if ((!shard.targetId || shard.targetId === ball.id)
        && ball !== owner
        && ball.alive
        && Math.hypot(shard.x - ball.x, shard.y - ball.y) < BALL_RADIUS + PROJECTILE_HIT_PADDING) {
        if (shard.kind === 'glass') {
          // 碎镜碎片防重：同波（同 born tick）对同一球只结算一次
          const glassHits = owner.roleState.glassHits;
          if (glassHits[ball.id] === shard.born) {
            shards.splice(i, 1);
            break;
          }
          glassHits[ball.id] = shard.born;
        }
        if (shard.kind === 'stored_ice') applyChill(ctx, owner, ball);
        else if (shard.kind === 'bottle') {
          ctx.blast(owner, ball, 55, 4, { kind: 'brew_splash', variant: ['red', 'blue', 'gold'][shard.type] });
        } else {
          applyImpact(ctx, ball, shard.n, owner, { kind: shard.released ? 'amber_shot' : SHARD_DAMAGE_KIND[shard.kind] });
        }
        shards.splice(i, 1);
        break;
      }
    }
  }
}
