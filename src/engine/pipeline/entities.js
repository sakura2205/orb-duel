// 场地实体管线（阶段 2.1 引擎内核）。
// fly() 等价复刻基线 step.js fly()：推进通用投射物（shards 集合），
// lance（霜法冰晶）与 missiles 中的 disc/bottle/bee 分别由 frost/magnet/brew/hive 插件在各自
// tick 相位驱动，此处一律跳过。基线的 rings 环属于纯视觉层，引擎不建模。
import { BALL_RADIUS } from '../../config/constants.js';
import { advanceShot } from '../rules/ballistics.js';
import { applyChill } from '../roles/frost.js';
import { applyImpact } from '../rules/damage.js';
import { dist } from '../rules/targeting.js';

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
 * 顺序与基线一致：生命/主人检查 → 位移 → 边界反弹 → 命中结算。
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
    advanceShot(shard, state);
    // 飞行中可被沿途敌人截住，包括大奖金币和琥珀反射弹。
    for (const ball of state.balls) {
      if (ball.factionId !== owner.factionId
        && ball.alive
        && dist(shard, ball) < BALL_RADIUS + PROJECTILE_HIT_PADDING) {
        if (shard.kind === 'glass') {
          // 碎镜碎片防重：同波（同 born tick）对同一球只结算一次
          const glassHits = owner.roleState.glassHits;
          if (glassHits[ball.id] === shard.born) {
            shards.splice(i, 1);
            break;
          }
          glassHits[ball.id] = shard.born;
        }
        if (shard.kind === 'leech' && !shard.released) {
          const dealt = ctx.hit(owner, ball, shard.n, { reportHit: true, kind: 'dice_steal' });
          ctx.heal(owner, dealt, 'dice_steal');
        } else if (shard.kind === 'stored_ice') applyChill(ctx, owner, ball);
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
