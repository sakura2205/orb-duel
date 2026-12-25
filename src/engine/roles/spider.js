// 蜘蛛：每次撞墙都从上一个撞墙点拉一根丝，敌人碰到会被黏慢；几根丝围成一圈就收网，伤到网里的人。
import { BALL_RADIUS } from '../../config/constants.js';
import { dist, distToSegment, enemiesOf } from '../rules/targeting.js';

const THREAD_LIMIT = 9;
const THREAD_LENGTH_MIN = 60;
const THREAD_STRENGTH = 5;      // 被撞几次后断开
const TOUCH_DAMAGE = 2;
const TOUCH_LOCK_TICKS = 60;
const SLOW_TICKS = 60;

const NET_WARN_TICKS = 60;
const NET_DAMAGE = 20;
const NET_SLOW_TICKS = 150;
const NET_AREA_MIN = 5000;
const SNAP_TICKS = 24;

function signal(ctx, ball, action, at) {
  ctx.emit('spider_web', { ballId: ball.id, action, x: at.x, y: at.y });
}

/** 两根丝的交点；不相交返回 null。 */
function crossing({ a, b }, { a: c, b: d }) {
  const [rx, ry, sx, sy] = [b.x - a.x, b.y - a.y, d.x - c.x, d.y - c.y];
  const denominator = rx * sy - ry * sx;
  if (Math.abs(denominator) < 1e-6) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / denominator;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x + rx * t, y: a.y + ry * t } : null;
}

function areaOf(points) {
  return Math.abs(points.reduce((sum, { x, y }, i) => {
    const next = points[(i + 1) % points.length];
    return sum + x * next.y - next.x * y;
  }, 0)) / 2;
}

/** 射线法：点是否在多边形里。 */
function isEnclosed(points, { x, y }) {
  return points.reduce((inside, a, i) => {
    const b = points.at(i - 1);
    const crosses = (a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x;
    return crosses ? !inside : inside;
  }, false);
}

/** 新丝与之前连成一串的丝相交，就围出一圈；从最近的丝找起，断开的地方不再往前找。 */
function closeLoop(ctx, ball, thread) {
  const rs = ball.roleState;
  const corners = [thread.a];
  for (let i = rs.threads.length - 1; i >= 0; i--) {
    const earlier = rs.threads[i];
    if (earlier.seq !== thread.seq - corners.length) return;
    const point = i < rs.threads.length - 1 ? crossing(earlier, thread) : null;
    const loop = point && [point, ...corners];
    if (loop && areaOf(loop) >= NET_AREA_MIN) {
      rs.nets.push({ points: loop, born: ctx.tick });
      rs.threads.splice(i);
      signal(ctx, ball, 'close', point);
      return;
    }
    corners.push(earlier.a);
  }
}

function spin(ctx, ball) {
  const rs = ball.roleState;
  const here = { x: ball.x, y: ball.y };
  const from = rs.anchor;
  rs.anchor = here;
  if (!from || dist(from, here) < THREAD_LENGTH_MIN) return;
  rs.seq += 1;
  const thread = { a: from, b: here, seq: rs.seq, strength: THREAD_STRENGTH, lockUntil: {} };
  closeLoop(ctx, ball, thread);
  rs.threads.push(thread);
  if (rs.threads.length > THREAD_LIMIT) rs.threads.shift();
  ctx.cast(ball);
  signal(ctx, ball, 'spin', here);
}

function catchOnThreads(ctx, ball, enemies) {
  const rs = ball.roleState;
  for (const thread of rs.threads) {
    for (const enemy of enemies) {
      if (thread.lockUntil[enemy.id] > ctx.tick || distToSegment(enemy, thread.a, thread.b) > BALL_RADIUS) continue;
      thread.lockUntil[enemy.id] = ctx.tick + TOUCH_LOCK_TICKS;
      thread.strength -= 1;
      enemy.slowUntil = Math.max(enemy.slowUntil, ctx.tick + SLOW_TICKS);
      ctx.hit(ball, enemy, TOUCH_DAMAGE, { kind: 'spider_silk', reportHit: true });
      if (!ball.alive) return;
    }
  }
  rs.threads = rs.threads.filter((thread) => thread.strength > 0);
}

function snapNets(ctx, ball, enemies) {
  const rs = ball.roleState;
  for (const net of rs.nets) {
    if (ctx.tick - net.born !== NET_WARN_TICKS) continue;
    signal(ctx, ball, 'snap', net.points[0]);
    for (const enemy of enemies) {
      if (!isEnclosed(net.points, enemy)) continue;
      enemy.slowUntil = Math.max(enemy.slowUntil, ctx.tick + NET_SLOW_TICKS);
      ctx.hit(ball, enemy, NET_DAMAGE, { kind: 'spider_net', reportHit: true });
      if (!ball.alive) return;
    }
  }
  rs.nets = rs.nets.filter((net) => ctx.tick - net.born < NET_WARN_TICKS + SNAP_TICKS);
}

export const spiderPlugin = {
  roleKey: 'spider',
  tickOrder: 73,
  initRoleState: () => ({ anchor: null, seq: 0, threads: [], nets: [] }),
  onTick(ball, ctx) {
    const enemies = enemiesOf(ball, ctx.state).filter((enemy) => !(enemy.phaseUntil > ctx.tick));
    catchOnThreads(ctx, ball, enemies);
    if (ball.alive) snapNets(ctx, ball, enemies);
  },
  onWallBounce(ball, info, ctx) {
    spin(ctx, ball);
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    Object.assign(ball.roleState, { anchor: null, threads: [], nets: [] });
  },
  getTelemetry(ball) {
    const { threads, nets } = ball.roleState;
    return { kind: 'spider', threads: threads.length, nets: nets.length };
  },
};
