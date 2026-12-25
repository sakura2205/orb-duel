// 建筑师（builder）引擎插件：短墙、围城与碎墙。
// 等价基线 src/skills/expansion/builder.js（builder/barriers）：
// - 建墙（600 tick 冷却，围城期间暂停）：沿主速度轴在身边（内沿 clamp 72）立 hp 3 短墙；
//   集满 4 面开启 300 tick 围城（墙向场心匀速收拢），收拢结束在场心爆出 165 半径 14 伤。
// - 撞墙（resolveBarriers 钩子——引擎移动链对每颗球调用一次，本插件
//   一次扫全場建筑师的墙，命中序与基线 barriers 完全一致）：轴带命中（垂直墙轴半带
//   66+R、贴面偏移 R+6、锁 18 tick；围城期间无视来向）→ 位置钳到墙沿 + 速度沿墙轴
//   反射 + 建筑师结算 10 伤；墙 hp 耗尽碎裂：128 半径 10 伤爆波。
//   builder 自己的球不撞自己的墙（基线 barriers 跳过 p === b；引擎只对其他建筑师调钩子）。
// 实体：entities.walls（kind: 'wall'，可摧毁部署物——建筑师阵亡时引擎统一清理并广播）。
// 事件：builder_wall_place / builder_wall_shatter / builder_siege_detonate。
import { BALL_RADIUS } from '../../config/constants.js';
import { keepInside } from '../rules/arena.js';

const BUILD_COOLDOWN_TICKS = 600;
const WALL_HP = 3;
const WALL_HALF_SPAN = 66; // 垂直墙轴方向的半带宽度（命中判定 66 + R）
const WALL_SURFACE_GAP = 6; // 沿墙轴的贴面偏移（反弹位置 R + 6）
const WALL_LOCK_TICKS = 18;
const WALL_TOUCH_DAMAGE = 10;
const WALL_COUNT_LIMIT = 4;
const COLLAPSE_TICKS = 300;
const WALL_INSET = 72;
const SHATTER_RADIUS = 128;
const SHATTER_DAMAGE = 10;
const SIEGE_RADIUS = 165;
const SIEGE_DAMAGE = 14;

/** 该建筑师的存活墙数（等价基线 k.units.length）。 */
export function wallCount(ctx, ownerId) {
  let count = 0;
  for (const wall of ctx.state.entities.walls) {
    if (wall.ownerId === ownerId) count += 1;
  }
  return count;
}

/** 该建筑师的墙列表（插入序，等价基线 k.units）。 */
function ownedWalls(state, ownerId) {
  return state.entities.walls.filter((wall) => wall.ownerId === ownerId);
}

/**
 * 墙碰撞解析（等价基线 barriers(b)；引擎移动链在位移后调用，返回墙法线或 null）。
 * 与基线一致：命中后继续扫剩余墙（一面墙的反弹可把球推入另一面的命中带），
 * 球阵亡立即返回。返回首个命中的法线（多墙命中时法线仅供事件记录）。
 */
export function resolveBarriers(ball, _barrierHint, ctx) {
  const { state } = ctx;
  const tick = ctx.tick;
  let normal = null;
  for (const builderBall of state.balls) {
    const isBuilder =
      builderBall.roleKey === 'builder'
      || (builderBall.roleKey === 'mimic' && builderBall.roleState?.copiedKey === 'builder');
    if (!isBuilder || builderBall === ball || !builderBall.alive) continue;
    const builderRs = builderBall.roleKey === 'mimic' ? builderBall.roleState.subState : builderBall.roleState;
    const collapsing = (builderRs?.collapse ?? 0) > 0;
    const walls = ownedWalls(state, builderBall.id);
    for (let i = walls.length - 1; i >= 0; i--) {
      const wall = walls[i];
      // a = 墙轴（反弹与锁沿该轴）；c = 另一轴（带宽判定沿该轴）
      const a = wall.axis;
      const c = a === 'x' ? 'y' : 'x';
      if (
        Math.abs(ball[c] - wall[c]) > WALL_HALF_SPAN + BALL_RADIUS
        || Math.abs(ball[a] - wall[a]) > BALL_RADIUS + WALL_SURFACE_GAP
        || wall.lockIds[ball.id] >= tick
      ) continue;
      const sign = Math.sign(ball[a] - wall[a]) || 1;
      // 围城期间无视来向，平时只反弹朝墙运动的球（等价基线 sign * d >= 0 跳过）
      if (sign * ball[`v${a}`] >= 0 && !collapsing) continue;
      // 围城期间锁到收拢结束，平时锁 18 tick（等价基线 kit.collapse || clock() + 18）
      wall.lockIds[ball.id] = collapsing ? builderBall.roleState.collapse : tick + WALL_LOCK_TICKS;
      ball[a] = wall[a] + sign * (BALL_RADIUS + WALL_SURFACE_GAP);
      ball[`v${a}`] = sign * Math.abs(ball[`v${a}`]);
      if (!normal) {
        normal = a === 'x' ? { normalX: sign, normalY: 0 } : { normalX: 0, normalY: sign };
      }
      ctx.hit(builderBall, ball, WALL_TOUCH_DAMAGE, { kind: 'builder_wall' });
      wall.hp -= 1;
      if (wall.hp <= 0) {
        // 碎墙：销毁（deployable_destroyed 由引擎统一广播）+ 爆波 + 施法时间戳
        ctx.destroyEntity(wall, { destroyerId: ball.id });
        ctx.emit('builder_wall_shatter', {
          ballId: builderBall.id,
          eid: wall.eid,
          splashDamage: SHATTER_DAMAGE,
          x: wall.x,
          y: wall.y,
        });
        ctx.cast(builderBall);
        ctx.blast(builderBall, wall, SHATTER_RADIUS, SHATTER_DAMAGE, { kind: 'builder_shatter' });
      }
      if (!ball.alive || ball.hp <= 0) return normal;
    }
  }
  return normal;
}

export const builderPlugin = {
  roleKey: 'builder',
  initRoleState() {
    // collapse：围城收拢结束的绝对 tick（0 = 未在围城）
    return { collapse: 0, age: 0, lastAt: -1 };
  },
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state } = ctx;
    const tick = ctx.tick;
    // 建墙（等价基线 !k.collapse && ready(p, 600)：围城期间冷却暂停）
    if (!rs.collapse && ctx.ready(ball, BUILD_COOLDOWN_TICKS)) {
      const axis = Math.abs(ball.vx) > Math.abs(ball.vy) ? 'x' : 'y';
      const wall = ctx.spawnEntity('walls', {
        kind: 'wall',
        ownerId: ball.id,
        x: Math.max(WALL_INSET, Math.min(state.width - WALL_INSET, ball.x)),
        y: Math.max(WALL_INSET, Math.min(state.height - WALL_INSET, ball.y)),
        axis,
        hp: WALL_HP,
        lockIds: {},
      });
      keepInside(state.edges, wall, WALL_INSET);
      ctx.cast(ball);
      const count = wallCount(ctx, ball.id);
      ctx.emit('builder_wall_place', {
        ballId: ball.id,
        eid: wall.eid,
        wallCount: count,
      });
      if (count === WALL_COUNT_LIMIT) {
        // 围城：300 tick 后墙抵场心并爆出 14 伤（等价基线 k.collapse = clock() + 300）
        rs.collapse = tick + COLLAPSE_TICKS;
        ctx.cast(ball);
        for (const w of ownedWalls(state, ball.id)) {
          w.dx = (state.width / 2 - w.x) / COLLAPSE_TICKS;
          w.dy = (state.height / 2 - w.y) / COLLAPSE_TICKS;
        }
      }
    }
    // 围城推进（等价基线 if (k.collapse) 分支）
    if (rs.collapse) {
      const walls = ownedWalls(state, ball.id);
      for (const wall of walls) {
        wall.x += wall.dx;
        wall.y += wall.dy;
      }
      if (rs.collapse <= tick) {
        if (walls.length) {
          ctx.emit('builder_siege_detonate', {
            ballId: ball.id,
            damage: SIEGE_DAMAGE,
          });
          ctx.blast(
            ball,
            { x: state.width / 2, y: state.height / 2 },
            SIEGE_RADIUS,
            SIEGE_DAMAGE,
            { kind: 'builder_siege' },
          );
        }
        // 收拢结束清墙（等价基线 k.units = []; k.collapse = 0）
        for (const wall of [...state.entities.walls]) {
          if (wall.ownerId === ball.id) ctx.destroyEntity(wall);
        }
        rs.collapse = 0;
      }
    }
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated() {},
  getTelemetry(ball, ctx) {
    return {
      kind: 'builder',
      wallCount: wallCount(ctx, ball.id),
      siegeCollapsing: ball.roleState.collapse > 0,
      buildTicksRemaining: Math.max(0, BUILD_COOLDOWN_TICKS - (ball.roleState.age ?? 0)),
    };
  },
  resolveBarriers,
  tickOrder: 230,
};
