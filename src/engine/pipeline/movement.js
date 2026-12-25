// 移动管线（阶段 2.1 引擎内核）。
// moveBalls(ctx) 等价复刻基线 moveBalls：击退过期 → 跳过条件 → 魅惑追击 → 寒气减速
// → 引力场偏移 → 速度倍率 → 位移与轨迹 → 幽灵相位环绕 → 建筑师短墙反弹（resolveBarriers
// 钩子）→ 地形障碍反弹 → 边界反弹 → 墙弹链（火花窗口引爆 → 御风猛击 → onWallBounce 钩子 → 墙弹事件
// → 10% 自瞄 → 符号修正）。
import {
  BALL_RADIUS,
  BASE_SPEED,
  DT,
} from '../../config/constants.js';
import {
  CHARM_CHASE_PACE,
  CHILL_SLOW_PER_STACK,
  KNOCKBACK_PACE,
  SPARK_WALL_WINDOW_TICKS,
  TRAIL_LENGTH,
} from '../../config/balance.js';
import { HASTE_PACE } from '../../config/items.js';
import { glide } from '../rules/airborne.js';
import { bounceInside, reflect, wrapAcross } from '../rules/arena.js';
import { aimVelocity } from '../rules/targeting.js';
import { bounceOffSolids, groundPace, passPortals, rideBelts } from '../rules/terrain.js';
// 引爆与猛击分别由雷电/御风模块实现（引擎按基线硬编码顺序调用）
import { detonateSpark } from '../roles/lightning.js';
import { applySlam } from '../roles/wind.js';

/** 幽灵相位中（穿墙环绕）。 */
function isPhased(ball, tick) {
  return ball.phaseUntil > tick;
}

/** 潜水和跳跃只是碰不到，仍留在场内撞墙；其余虚化会穿墙从对侧出来。 */
const STAYS_INSIDE = new Set(['hunter', 'frog']);

function staysInside(ball) {
  return STAYS_INSIDE.has(ball.roleKey === 'mimic' ? ball.roleState?.copiedKey : ball.roleKey);
}

/** 相位中的球穿出边界后从对侧进场；返回是否发生了穿越。 */
function wrapPhased({ width, height, edges }, ball) {
  if (edges.length) return wrapAcross(edges, ball);
  if (ball.x >= 0 && ball.y >= 0 && ball.x <= width && ball.y <= height) return false;
  ball.x = (ball.x + width) % width;
  ball.y = (ball.y + height) % height;
  return true;
}

/** 通用速度倍率：蓝药减速 0.65 × 潮汐踏浪 1.55 × 道具疾速（等价基线 speed() 的通用因子）。 */
function statusSpeedMultiplier(ball, tick) {
  let factor = 1;
  if (ball.slowUntil > tick) factor *= 0.65;
  if (ball.surfUntil > tick) factor *= 1.55;
  if (ball.hasteUntil > tick) factor *= HASTE_PACE;
  return factor;
}

/** 扎根的球不会被击退、牵引或换位带走。 */
export function holdGround({ balls }) {
  for (const ball of balls) {
    if (ball.anchor) Object.assign(ball, { x: ball.anchor.x, y: ball.anchor.y, vx: 0, vy: 0 });
  }
}

/**
 * 推进全部球体一个 tick。对每个球按基线顺序执行完整移动链。
 * 钩子约定：
 * - plugin.applyFieldForce(ball, ctx)：引力场类位移（直接修改 ball.x/y，先于速度位移）。
 * - plugin.getSpeedMultiplier(ball, ctx)：狂战等角色的速度倍率（其余由引擎通用处理）。
 * - plugin.resolveBarriers(ball, ctx)：检查球是否撞上该插件部署的短墙；
 *   反弹时返回 { normalX, normalY }（墙法线），否则返回 null。内部可造成伤害/碎墙。
 * - plugin.onWallBounce(ball, ctx, info)：墙弹钩子（剑客叠层/吸血鬼延烧/壁垒回盾），
 *   返回当前叠层数（用于 wall_bounce 事件 stacks；无叠层概念返回 0）。
 */
export function moveBalls(ctx) {
  const { state } = ctx;
  const tick = state.tick;
  for (const ball of state.balls) {
    // 击退过期：超时 / 施放者阵亡 / 被咬合 / 咬人中 / 被冻结（等价基线 b.push 清理条件）
    if (ball.push) {
      const pusher = ctx.ballById(ball.push.ownerBallId);
      if (tick > ball.push.untilTick
        || !pusher || !pusher.alive
        || ball.grappledById != null || ball.grappleTargetId != null
        || ball.frozenTicks > 0) {
        ball.push = null;
      }
    }
    if (ball.alive && ball.airborne) {
      glide(ctx, ball);
      continue;
    }
    // 跳过移动：阵亡 / 扎根 / 被咬合 / 咬人中 / 冻结 / 炼金定身
    if (!ball.alive || ball.anchor
      || ball.grappledById != null || ball.grappleTargetId != null
      || ball.frozenTicks > 0
      || ball.stasisUntil > tick) {
      continue;
    }

    let pace = ball.push ? KNOCKBACK_PACE : 1;
    // 魅惑追击：面向魅惑者重定向（击退优先，压过追击）
    if (ball.charmUntil > tick && ball.charmerId != null && !ball.push) {
      const charmer = ctx.ballById(ball.charmerId);
      if (charmer) {
        const angle = Math.atan2(charmer.y - ball.y, charmer.x - ball.x);
        ball.vx = BASE_SPEED * Math.cos(angle);
        ball.vy = BASE_SPEED * Math.sin(angle);
        pace = CHARM_CHASE_PACE;
      }
    }
    // 寒气减速：每层 -7%（击退期间不结算）
    if (!ball.push) pace *= 1 - CHILL_SLOW_PER_STACK * ball.chill;

    // 引力场偏移（重力黑洞等；先于速度位移，等价基线 gravityMove 位置）
    for (const plugin of Object.values(state.plugins)) {
      if (plugin.applyFieldForce) plugin.applyFieldForce(ball, null, ctx);
    }

    // 速度倍率：插件倍率（狂战）× 状态倍率（蓝药 0.65 / 踏浪 1.55）
    const ownPlugin = state.plugins[ball.roleKey];
    if (ownPlugin.getSpeedMultiplier) {
      pace *= ownPlugin.getSpeedMultiplier(ball, null, ctx);
    }
    pace *= statusSpeedMultiplier(ball, tick);
    if (!isPhased(ball, tick)) {
      pace *= groundPace(state.terrain, ball);
      rideBelts(state.terrain, ball);
    }

    // 位移与轨迹
    ball.x += ball.vx * DT * pace;
    ball.y += ball.vy * DT * pace;
    ball.trail.unshift([ball.x, ball.y]);
    ball.trail.length = Math.min(TRAIL_LENGTH, ball.trail.length);

    // 幽灵相位：出界则环形回绕并清空轨迹（等价基线 phased 分支）
    if (isPhased(ball, tick) && !staysInside(ball)) {
      if (wrapPhased(state, ball)) {
        ball.trail = [];
        ctx.emit('trail_reset', { ballId: ball.id, reason: 'phase' });
      }
      continue;
    }

    if (!isPhased(ball, tick)) passPortals(ctx, ball);

    // resolveBarriers 内部已遍历所有建筑师和墙体，每颗移动球仅调用一次。
    const builtWall = state.plugins.builder?.resolveBarriers?.(ball, null, ctx) ?? null;
    if (!ball.alive) continue;
    // 地形障碍与短墙同样算撞墙；潜水中的猎手从障碍下方穿过。
    const barrier = builtWall ?? (isPhased(ball, tick) ? null : bounceOffSolids(ctx, ball));
    let wall = barrier !== null;
    let edgeX = 0;
    let edgeY = 0;

    // 边界反弹（clamp + 速度翻转）
    if (ball.x < BALL_RADIUS || ball.x > state.width - BALL_RADIUS) {
      ball.x = Math.min(state.width - BALL_RADIUS, Math.max(BALL_RADIUS, ball.x));
      edgeX = ball.x === BALL_RADIUS ? 1 : -1;
      ball.vx = Math.abs(ball.vx) * edgeX;
      wall = true;
    }
    if (ball.y < BALL_RADIUS || ball.y > state.height - BALL_RADIUS) {
      ball.y = Math.min(state.height - BALL_RADIUS, Math.max(BALL_RADIUS, ball.y));
      edgeY = ball.y === BALL_RADIUS ? 1 : -1;
      ball.vy = Math.abs(ball.vy) * edgeY;
      wall = true;
    }

    // 非矩形场地的斜边
    const slope = bounceInside(state.edges, ball, BALL_RADIUS);
    if (!wall && !slope) continue;
    const surface = barrier ?? slope;
    const normal = () => ({
      normalX: surface ? surface.normalX : ball.vx > 0 ? -1 : 1,
      normalY: surface ? surface.normalY : ball.vy > 0 ? -1 : 1,
    });

    // ── 墙弹链 ─────────────────────────────────────────────
    // ① 电火花引爆窗口：临近引爆（最后 240 tick）时撞墙立即引爆
    if (ball.spark && tick >= ball.spark.endTick - SPARK_WALL_WINDOW_TICKS) {
      detonateSpark(ctx, ball, 'wall');
    }
    if (!ball.alive) continue;
    // ② 御风猛击：阵风撞墙消散并结算 slam 伤害（传入墙法线供事件记录）
    if (ball.push) {
      applySlam(ctx, ball, normal());
    }
    if (!ball.alive) continue;
    // ③ 墙弹钩子（剑客叠层 / 吸血鬼延烧 / 壁垒回盾），返回叠层数
    const plugin = state.plugins[ball.roleKey];
    let stacks = 0;
    if (plugin.onWallBounce) {
      stacks = plugin.onWallBounce(ball, {
        edgeX, edgeY,
        hitBarrier: surface !== null,
        ...normal(),
      }, ctx) ?? 0;
    }
    ctx.emit('wall_bounce', {
      ballId: ball.id,
      roleKey: ball.roleKey,
      stacks,
      hitBarrier: barrier !== null,
      x: ball.x,
      y: ball.y,
      ...normal(),
    });
    // ④ 10% 概率自瞄最近的未咬合目标（撞短墙反弹时跳过）
    const targets = state.balls.filter((other) => other !== ball
      && other.alive
      && other.grappleTargetId == null
      && other.grappledById == null);
    if (!barrier && targets.length && state.rng.next() < 0.1) {
      const target = ctx.pickRandom(targets);
      const aimed = aimVelocity(ball, target, 0.16, state.rng);
      ball.vx = aimed.vx;
      ball.vy = aimed.vy;
    }
    // ⑤ 符号修正（贴墙时保证速度指向场地内）
    if (ball.x === BALL_RADIUS || ball.x === state.width - BALL_RADIUS) {
      ball.vx = (ball.x === BALL_RADIUS ? 1 : -1) * Math.abs(ball.vx);
    }
    if (ball.y === BALL_RADIUS || ball.y === state.height - BALL_RADIUS) {
      ball.vy = (ball.y === BALL_RADIUS ? 1 : -1) * Math.abs(ball.vy);
    }
    if (slope) reflect(ball, slope);
  }
}
