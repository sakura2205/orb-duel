// 剑客（sword）引擎插件：叠层斩击。
// 等价基线 src/skills/sword.js：首触先手 strike（叠层越高伤害越高），
// tier 1 破甲削盾 4 点、tier 2/3 剑气 AOE（160/300 半径 7/14 伤害），
// 受魅惑（被目标魅惑着）刀伤 ×0.65 向上取整；斩击后叠层清零。
// 撞墙叠层（引擎 onWallBounce 钩子调度）。契约 helper：模块级导出 strike。
import { applyDamage, applyImpact } from '../rules/damage.js';
import { dist } from '../rules/targeting.js';

/** 叠层门槛：0/5/10/15 → tier 0~3（等价基线 thresholds + findLastIndex）。 */
export const THRESHOLDS = [0, 5, 10, 15];

function tierOf(stacks) {
  let level = 0;
  for (let i = 0; i < THRESHOLDS.length; i++) {
    if (stacks >= THRESHOLDS[i]) level = i;
  }
  return level;
}

/** 攻击力：1 + 4n + floor(n/4)。 */
function attackValue(stacks) {
  return 1 + 4 * stacks + Math.floor(stacks / 4);
}

// 基线对齐导出（测试与场景转录使用）
export const thresholds = THRESHOLDS;
export const tier = tierOf;
export const attack = attackValue;

export function slashDamage(a, b, damage, tick) {
  return a.charmUntil > tick && a.charmerId === b.id ? Math.ceil(damage * 0.65) : damage;
}

/**
 * 先手斩击（等价基线 strike(a, b)；由碰撞管线在穿盾削伤前调用）。
 * 顺序严格等价：破甲 → 剑气 AOE → 主目标伤害 → 叠层清零。
 */
export function strike(ctx, a, b) {
  const stacks = a.roleState.stacks;
  const level = tierOf(stacks);
  const damage = attackValue(stacks);
  // 破甲：tier 1（5~9 层）且目标持盾 → 直接削 4 点盾（不经伤害管线，等价基线）
  const shredded = level === 1 ? Math.min(4, b.shield) : 0;
  ctx.emit('sword_slash', {
    ballId: a.id, targetId: b.id, x: a.x, y: a.y,
    angle: Math.atan2(b.y - a.y, b.x - a.x),
    damage, tier: level, stacks, armorBreak: shredded > 0,
  });
  b.shield -= shredded;
  // 剑气：tier 2/3 对主目标周围（不含攻击者与主目标）存活球 AOE（impact 通道）
  if (level >= 2) {
    const radius = level === 3 ? 300 : 160;
    const waveDamage = level === 3 ? 14 : 7;
    for (const t of ctx.state.balls) {
      if (t === a || t === b || !t.alive) continue;
      if (dist(t, b) < radius) {
        applyImpact(ctx, t, waveDamage, a, { kind: 'sword_wave' });
      }
    }
  }
  // 主目标：攻击者正被目标魅惑着 → 刀伤 ×0.65 向上取整（hurt 通道，护盾可挡）
  applyDamage(ctx, b, slashDamage(a, b, damage, ctx.tick), {
    source: a,
    kind: 'sword_slash',
  });
  a.roleState.stacks = 0;
}

export const swordPlugin = {
  roleKey: 'sword',
  initRoleState() {
    return { stacks: 0 };
  },
  onTick() {},
  onWallBounce(ball, _hit, ctx) {
    const stacks = ++ball.roleState.stacks;
    if (THRESHOLDS.includes(stacks)) {
      ctx.emit('sword_tier_up', { ballId: ball.id, tier: tierOf(stacks), stacks });
    }
    return stacks;
  },
  onBallCollision(ball, other, ctx) {
    strike(ctx, ball, other);
  },
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated() {},
  getTelemetry(ball) {
    const stacks = ball.roleState.stacks;
    return { kind: 'sword', stacks, attack: attackValue(stacks), tier: tierOf(stacks) };
  },
  touchPriority: 100,
};
