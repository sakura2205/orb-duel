import { isInside, keepInside } from '../rules/arena.js';
import { launchAngle, returnAngle } from '../rules/ballistics.js';
// 磁匠（magnet）引擎插件：磁刃（磁盘）去程回程与磁锁。
// 等价基线 src/skills/magnet.js：充能 780 tick（仅冻结暂停，咬合只挡出刃）后向最近球
// 掷出磁盘（missiles 集合 kind 'disc'，由本插件自行推进、管线 fly 跳过）；
// 去程 12/tick 命中 12 + floor(shield×0.95)，抵达目标后直线滑行 14 tick；
// 触界或滑行耗尽，折返瞬间稍微预判主人去向后直线返回，回程 14/tick 命中 5 + floor(shield×0.95)，
// 回程每命中一名敌人充能 +120，成功接住再 +180；未被回收则出界消散。
// 磁盘经过重力黑洞 210 内减速 0.4，去程进入 55 核心立即折返；
// 沿途切除 48 内任意存活园丁的荆棘（deployable_destroyed 'thorn' 自动发射）。
// 契约说明：基线伤害/目标选择均无阵营过滤（FFA 全体其他球），此处保持等价。
import { TRAINING_DUMMY } from '../../config/catalog.js';
import { BALL_RADIUS, TICK_HZ } from '../../config/constants.js';
import { applyDamage, releaseGrapple } from '../rules/damage.js';

const MAGNET_COOLDOWN_TICKS = 780;
const OUTBOUND_DAMAGE = 12;
const RETURN_DAMAGE = 5;
export const OUTBOUND_SPEED = 12;
const RETURN_SPEED = 14;
const SLOW_FACTOR = 0.4;
const WELL_CORE_RANGE = 55;
const WELL_HORIZON = 210;
const WELL_LIFE_TICKS = 180;
const DISC_HIT_PADDING = 17;
const GLIDE_TICKS = 14;
const LOCK_BONUS_TICKS = 120;
const CATCH_BONUS_TICKS = 180;
const THORN_CUT_RANGE_SQ = 48 * 48;

/** 存活判断（等价基线 hp 真值检查）。 */
function isAlive(ball) {
  return ball.alive && ball.hp > 0;
}

/** 重力黑洞激活判定（等价基线 w.age < lifeTicks；直接读 gravity 自管理的 age 字段，两路同钟）。 */
function wellActive(well) {
  return well.age < WELL_LIFE_TICKS;
}

/** 伤害后释放检查：任一方阵亡且带咬合关系即解开（等价基线 release 分支）。 */
function releaseDeadGrapples(ctx, candidates) {
  for (const ball of candidates) {
    if (isAlive(ball)) continue;
    if (ball.grappledById != null || ball.grappleTargetId != null) releaseGrapple(ctx, ball);
  }
}

export const magnetPlugin = {
  roleKey: 'magnet',
  initRoleState() {
    return { flux: 0 };
  },
  onTick(ball, ctx) {
    const { state } = ctx;
    const rs = ball.roleState;
    // ① 充能：仅冻结暂停（咬合期间继续充能，等价基线）
    if (ball.frozenTicks <= 0) {
      rs.flux = Math.min(MAGNET_COOLDOWN_TICKS, rs.flux + ctx.cooldownStep(ball));
    }
    // ② 出刃：无盘且充能满（冻结/咬合/未满均不出），目标取最近其他存活球
    let disc = state.entities.missiles.find((m) => m.kind === 'disc' && m.ownerId === ball.id) ?? null;
    if (!disc) {
      if (ball.frozenTicks > 0 || ball.grappledById != null || rs.flux < MAGNET_COOLDOWN_TICKS) return;
      const target = state.balls
        .filter((other) => other !== ball && isAlive(other))
        .sort((a, b) => Math.hypot(a.x - ball.x, a.y - ball.y) - Math.hypot(b.x - ball.x, b.y - ball.y))[0];
      if (!target) return;
      rs.flux = 0;
      disc = ctx.spawnEntity('missiles', {
        kind: 'disc',
        ownerId: ball.id,
        x: ball.x,
        y: ball.y,
        targetId: target.id,
        back: false,
        glideTicks: 0,
        angle: launchAngle(ctx, ball, target, OUTBOUND_SPEED * 120, 0.05),
        hitIds: {},
        tail: [],
      });
      ctx.emit('magnet_launch', {
        ballId: ball.id,
        eid: disc.eid,
        targetId: target.id,
        outboundDamage: OUTBOUND_DAMAGE,
        returnDamage: RETURN_DAMAGE,
      });
    }
    advanceDisc(ball, ctx, disc);
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball, ctx) {
    ctx.clearOwned('missiles', ball.id, 'disc');
  },
  getTelemetry(ball, ctx) {
    const rs = ball.roleState;
    const disc = ctx.state.entities.missiles.find((m) => m.kind === 'disc' && m.ownerId === ball.id) ?? null;
    return {
      kind: 'magnet',
      bladeTicksRemaining: Math.max(0, MAGNET_COOLDOWN_TICKS - (rs.flux ?? 0)),
      discReturning: disc ? disc.back : null,
      bladeReady: rs.flux >= MAGNET_COOLDOWN_TICKS && !disc,
    };
  },
  tickOrder: 110,
};

/** 折返并清空命中表；只有磁刃师会预判自身去向，琥珀放出的磁刃仍朝主人当时的位置飞。 */
function turnBack(ball, ctx, disc) {
  disc.angle = ball.roleKey === 'magnet'
    ? returnAngle(ctx, disc, ball, RETURN_SPEED * TICK_HZ)
    : Math.atan2(ball.y - disc.y, ball.x - disc.x);
  disc.back = true;
  disc.hitIds = {};
}

export function advanceDisc(ball, ctx, disc) {
  const { state } = ctx;
  const rs = ball.roleState;
  // ③ 磁盘推进（施放当帧即推进，等价基线）
  disc.tail ??= [];
  disc.tail.unshift([disc.x, disc.y]);
  if (disc.tail.length > 10) disc.tail.pop();
  const slowed = state.entities.wells.some(
    (well) => wellActive(well) && Math.hypot(disc.x - well.x, disc.y - well.y) < WELL_HORIZON,
  );
  // 去程进入黑洞核心：立即折返并清空命中表（当帧不位移不结算，等价基线 continue）
  if (!disc.back
    && state.entities.wells.some(
      (well) => wellActive(well) && Math.hypot(disc.x - well.x, disc.y - well.y) < WELL_CORE_RANGE,
    )) {
    turnBack(ball, ctx, disc);
    return;
  }
  const baseSpeed = disc.back ? (disc.returnSpeed ?? RETURN_SPEED) : (disc.outboundSpeed ?? OUTBOUND_SPEED);
  const speed = baseSpeed * (slowed ? SLOW_FACTOR : 1);
  disc.x += speed * Math.cos(disc.angle);
  disc.y += speed * Math.sin(disc.angle);
  // ④ 割荆棘：48 内存活园丁的荆棘（等价基线 v === 4 分支，先于命中判定）
  for (const thorn of [...state.entities.thorns]) {
    const gardener = thorn.ownerId != null ? ctx.ballById(thorn.ownerId) : null;
    if (!gardener || !isAlive(gardener) || (gardener.roleKey !== 'garden' && gardener.roleKey !== TRAINING_DUMMY.key)) continue;
    if ((thorn.x - disc.x) ** 2 + (thorn.y - disc.y) ** 2 <= THORN_CUT_RANGE_SQ) {
      ctx.destroyEntity(thorn, { destroyerId: ball.id });
    }
  }
  // ⑤ 磁盘命中（基线无阵营过滤；命中过的不重复结算）
  for (const target of state.balls) {
    if (target === ball || !isAlive(target) || disc.hitIds[target.id]) continue;
    if (Math.hypot(disc.x - target.x, disc.y - target.y) > BALL_RADIUS + DISC_HIT_PADDING) continue;
    disc.hitIds[target.id] = true;
    // 折返时已清空 hitIds，回程每名敌人只奖励一次。
    if (disc.back && ball.roleKey === 'magnet' && target.factionId !== ball.factionId) {
      const bonus = Math.min(LOCK_BONUS_TICKS, MAGNET_COOLDOWN_TICKS - rs.flux);
      rs.flux += bonus;
      ctx.emit('magnet_lock', {
        ballId: ball.id,
        targetId: target.id,
        cooldownReductionTicks: bonus,
      });
    }
    if (target.id === disc.targetId && !disc.back) disc.glideTicks = GLIDE_TICKS;
    applyDamage(ctx, target, (disc.back ? RETURN_DAMAGE : OUTBOUND_DAMAGE) + Math.floor(target.shield * 0.95), {
      source: ball,
      reportHit: true, kind: disc.back ? 'magnet_return' : 'magnet_outbound',
    });
    releaseDeadGrapples(ctx, [ball, target]);
    // 主人阵亡（破盾反伤）即停止本帧命中结算（等价基线 break）
    if (!isAlive(ball)) break;
  }
  if (!ball.alive) return;
  // ⑥ 回收 / 折返判定
  if (disc.back) {
    if (Math.hypot(disc.x - ball.x, disc.y - ball.y) <= BALL_RADIUS) {
      if (ball.roleKey === 'magnet') {
        rs.flux = Math.min(MAGNET_COOLDOWN_TICKS, rs.flux + CATCH_BONUS_TICKS);
      }
      ctx.emit('magnet_catch', { ballId: ball.id, eid: disc.eid });
      ctx.destroyEntity(disc);
    } else if (disc.x < 0 || disc.x > state.width || disc.y < 0 || disc.y > state.height
      || !isInside(state.edges, disc.x, disc.y)) {
      ctx.destroyEntity(disc, { silent: true });
    }
  } else {
    let flip = false;
    if (disc.glideTicks > 0) {
      disc.glideTicks -= 1;
      if (disc.glideTicks === 0) flip = true;
    }

    if (!flip && (disc.x <= 0 || disc.x >= state.width || disc.y <= 0 || disc.y >= state.height)) {
      flip = true;
    }
    if (keepInside(state.edges, disc, 0)) flip = true;
    if (flip) {
      ctx.emit('magnet_turnaround', { ballId: ball.id, eid: disc.eid });
      turnBack(ball, ctx, disc);
    }
  }
}
