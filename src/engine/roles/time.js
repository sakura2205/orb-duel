// 时法师（time）引擎插件：时印标记与回溯。
// 随机横纵时间线捕获第一名触线敌人，记录当时的位置、速度与双方生命。倒计时 240 tick，每 6 tick 采样目标位置存入时标 path
//（供客户端回溯残影）。归零结算：先把施法者生命恢复到施放时（pendingHeal），
// 目标已阵亡则作废；否则解除目标咬合、清除目标在时印之后生成的传送门与未成熟
//（<90 tick）荆棘，把目标传送回时印位置并恢复其施放时速度、清空轨迹与击退，
// 最后结算 9 + min(5, 损失) + round(12×min(1, 距离/480)) + floor(shield×0.85) 伤害。
import { BALL_RADIUS } from '../../config/constants.js';
import { applyDamage, releaseGrapple } from '../rules/damage.js';
import { dist } from '../rules/targeting.js';

const TIME_COOLDOWN_TICKS = 750;
const REWIND_TICKS = 240;
const BASE_DAMAGE = 9;
const LOST_BONUS_CAP = 5;
const DIST_BONUS_DAMAGE = 12;
const DIST_SCALE = 480;
const TIME_SHIELD_RATIO = 0.85;
const PLANT_MATURITY_TICKS = 90;

/** 存活判断（等价基线 hp 真值检查）。 */
function isAlive(ball) {
  return ball.alive && ball.hp > 0;
}

/**
 * 回溯归零结算（等价基线 m.left === 0 分支）。
 * fromX/fromY 取结算前目标位置；selfHeal 为施法者实际回复量；extraDamage 为目标掉血加成。
 */
function resolveRewind(ctx, ball, mark, target) {
  const { state } = ctx;
  const recovered = mark.selfHp - ball.hp;
  ctx.destroyEntity(mark, { silent: true });
  // 目标已阵亡：回溯作废（等价基线 p.mark = null; continue）
  if (!target || !isAlive(target)) {
    ctx.heal(ball, recovered, 'time_rewind');
    return;
  }
  if (recovered > 0) ball.hp = mark.selfHp;
  const fromX = target.x;
  const fromY = target.y;
  const distance = dist(target, mark);
  if (target.grappleTargetId != null || target.grappledById != null) releaseGrapple(ctx, target);
  // 时序清除：目标在时印之后生成的门全部清除；未成熟（<90 tick）的荆棘一并清除
  //（非静默销毁：deployable_destroyed 自动发射，destroyerId 为空表示时序抹除）
  for (const gate of [...state.entities.portals]) {
    if (gate.ownerId !== target.id) continue;
    if (gate.born > mark.startTick) ctx.destroyEntity(gate, { destroyerId: null });
  }
  for (const plant of [...state.entities.thorns]) {
    if (plant.ownerId !== target.id) continue;
    if (plant.born > mark.startTick && state.tick - plant.born < PLANT_MATURITY_TICKS) {
      ctx.destroyEntity(plant, { destroyerId: null });
    }
  }
  // 传送回时印位置并恢复施放时速度（等价基线 t.x/t.y/t.dx/t.dy/trail/push 复位）
  target.x = mark.x;
  target.y = mark.y;
  target.vx = mark.vx;
  target.vy = mark.vy;
  target.trail = [];
  target.push = null;
  const lost = Math.max(0, mark.lifeHp - target.hp);
  const lostBonus = Math.min(LOST_BONUS_CAP, lost);
  const distanceBonus = Math.round(DIST_BONUS_DAMAGE * Math.min(1, distance / DIST_SCALE));
  const damage = BASE_DAMAGE + lostBonus + distanceBonus;
  const dealt = applyDamage(ctx, target, damage + Math.floor(TIME_SHIELD_RATIO * target.shield), {
    source: ball,
    kind: 'time_rewind',
  });
  ctx.emit('time_rewind', {
    ballId: ball.id,
    targetId: target.id,
    fromX,
    fromY,
    toX: mark.x,
    toY: mark.y,
    damage: dealt,
    selfHeal: Math.max(0, recovered),
    extraDamage: lostBonus,
  });
  // 施法者被反伤致死且被咬合：解开（等价基线 !p.hp && p.held 分支）
  if (!isAlive(ball) && ball.grappledById != null) releaseGrapple(ctx, ball);
}

export const timePlugin = {
  roleKey: 'time',
  initRoleState() {
    return { sand: 0, lastAt: -1 };
  },
  onTick(ball, ctx) {
    const { state } = ctx;
    const rs = ball.roleState;
    // ① 充能：冻结与咬合均暂停（等价基线）
    if (ball.frozenTicks <= 0 && ball.grappledById == null) {
      rs.sand = Math.min(TIME_COOLDOWN_TICKS, rs.sand + ctx.cooldownStep(ball));
    }
    // ② 时印倒计时（冻结/咬合中也照常流逝，等价基线顺序）
    const mark = state.entities.timeMarks.find((m) => m.ownerId === ball.id);
    if (mark) {
      mark.left -= 1;
      const target = ctx.ballById(mark.targetId);
      if (mark.left % 6 === 0 && target) {
        mark.path.push({ x: target.x, y: target.y });
      }
      if (mark.left > 0 && mark.left % 60 === 0) {
        ctx.emit('time_tick', { ballId: ball.id, remainingTicks: mark.left });
      }
      if (mark.left === 0) {
        resolveRewind(ctx, ball, mark, target);
        return;
      }
    }
    if (mark) return;
    // 在场地中段横放或竖放时间线，预热后只捕捉第一名触线敌球。
    if (!rs.wire) {
      if (ball.frozenTicks > 0 || ball.grappledById != null || rs.sand < TIME_COOLDOWN_TICKS) return;
      const vertical = ctx.rng.next() < 0.5;
      const at = (vertical ? state.width : state.height) * (0.25 + 0.5 * ctx.rng.next());
      rs.wire = { vertical, at, warm: 24, left: 360 };
      rs.sand = 0;
      return;
    }
    const wire = rs.wire;
    if (wire.warm > 0) { wire.warm--; return; }
    const target = state.balls.find(t => t.factionId !== ball.factionId && isAlive(t)
      && Math.abs((wire.vertical ? t.x : t.y) - wire.at) <= BALL_RADIUS);
    if (--wire.left === 0 || target) rs.wire = null;
    if (!target) return;
    const markX = Math.max(BALL_RADIUS, Math.min(state.width - BALL_RADIUS, target.x));
    const markY = Math.max(BALL_RADIUS, Math.min(state.height - BALL_RADIUS, target.y));
    rs.lastAt = ctx.tick;
    ctx.spawnEntity('timeMarks', {
      kind: 'timeMark',
      ownerId: ball.id,
      targetId: target.id,
      selfHp: ball.hp,
      lifeHp: target.hp,
      x: markX,
      y: markY,
      vx: target.vx,
      vy: target.vy,
      startTick: ctx.tick,
      left: REWIND_TICKS,
      path: [{ x: markX, y: markY }],
    }, REWIND_TICKS);
    ctx.emit('time_mark', {
      ballId: ball.id,
      targetId: target.id,
      delayTicks: REWIND_TICKS,
    });
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball, ctx) {
    ctx.clearOwned('timeMarks', ball.id);
  },
  getTelemetry(ball, ctx) {
    const rs = ball.roleState;
    const mark = ctx.state.entities.timeMarks.find((m) => m.ownerId === ball.id) ?? null;
    return {
      kind: 'time',
      markTicksRemaining: mark ? Math.max(0, mark.left) : null,
      rewindTicksRemaining: Math.max(0, TIME_COOLDOWN_TICKS - (rs.sand ?? 0)),
      paused: ball.grappledById != null,
      pendingHeal: mark ? Math.max(0, mark.selfHp - ball.hp) : 0,
    };
  },
  tickOrder: 120,
};
