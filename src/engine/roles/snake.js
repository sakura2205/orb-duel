// 贪吃蛇：吃场上随机刷出的豆子变长，敌人撞到身体会受伤，但也把那一节之后的尾巴撞断成豆子。
import { randomSpot, scaledCount } from '../rules/placement.js';
import { dist, enemiesOf, isTouching } from '../rules/targeting.js';

const BEAN_PERIOD = 40;
const BEAN_LIMIT = 14;
const BEAN_RADIUS = 9;
const BEAN_MARGIN = 26;
const BEAN_COLORS = 5;

const START_LENGTH = 6;
const LENGTH_MAX = 18;
const SEGMENT_RADIUS = 13;
const FIRST_GAP = 40;           // 第一节离球心的距离，之后每节相隔 SEGMENT_GAP
const SEGMENT_GAP = 25;
const PATH_STEP = 5;
/** 一步移动超过这个距离视为传送，身体从新位置重新拖出来。 */
const JUMP_DISTANCE = 40;

const BASE_DAMAGE = 15;
const LENGTH_PER_DAMAGE = 2;    // 每长 2 节，伤害多 1 点
const HIT_LOCK_TICKS = 48;
const SCATTER = 34;

function signal(ctx, ball, action, at) {
  ctx.emit('snake_body', { ballId: ball.id, action, x: at.x, y: at.y });
}

/** 记录头部走过的路线，最新的在最前；只留下够整条身体用的长度。 */
function recordPath(rs, ball) {
  const [last] = rs.path;
  const moved = last ? dist(last, ball) : Infinity;
  if (moved > JUMP_DISTANCE) rs.path = [{ x: ball.x, y: ball.y }];
  else if (moved >= PATH_STEP) rs.path.unshift({ x: ball.x, y: ball.y });
  const reach = Math.ceil((FIRST_GAP + LENGTH_MAX * SEGMENT_GAP) / PATH_STEP) + 1;
  if (rs.path.length > reach) rs.path.length = reach;
}

/** 沿走过的路线排开每一节；路线还不够长时后面的节暂时收在体内。 */
function layBody(rs, ball) {
  const body = [];
  let from = ball;
  let travelled = 0;
  for (const to of rs.path) {
    const step = dist(from, to);
    let target = FIRST_GAP + body.length * SEGMENT_GAP;
    while (body.length < rs.length && step > 0 && travelled + step >= target) {
      const t = (target - travelled) / step;
      body.push({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
      target += SEGMENT_GAP;
    }
    travelled += step;
    from = to;
  }
  rs.body = body;
}

function eatBeans(ctx, ball) {
  const rs = ball.roleState;
  rs.beans = rs.beans.filter((bean) => {
    if (rs.length >= LENGTH_MAX || !isTouching(bean, BEAN_RADIUS, ball, ctx.tick)) return true;
    rs.length += 1;
    signal(ctx, ball, 'eat', bean);
    return false;
  });
}

/** 从第 index 节断开，断掉的部分散落成豆子。 */
function cutTail(ctx, ball, index) {
  const rs = ball.roleState;
  for (const { x, y } of rs.body.slice(index)) {
    rs.beans.push({
      x: x + (ctx.rng.next() - 0.5) * SCATTER,
      y: y + (ctx.rng.next() - 0.5) * SCATTER,
      color: ctx.randomInt(BEAN_COLORS),
    });
  }
  signal(ctx, ball, 'cut', rs.body[index]);
  rs.length = index;
  rs.body.length = index;
}

function hitWithBody(ctx, ball) {
  const rs = ball.roleState;
  for (const enemy of enemiesOf(ball, ctx.state)) {
    if (rs.lockUntil[enemy.id] > ctx.tick) continue;
    const index = rs.body.findIndex((segment) => isTouching(segment, SEGMENT_RADIUS, enemy, ctx.tick));
    if (index < 0) continue;
    rs.lockUntil[enemy.id] = ctx.tick + HIT_LOCK_TICKS;
    const damage = BASE_DAMAGE + Math.floor(rs.length / LENGTH_PER_DAMAGE);
    cutTail(ctx, ball, index);
    ctx.hit(ball, enemy, damage, { kind: 'snake_body', reportHit: true });
    if (!ball.alive) return;
  }
}

export const snakePlugin = {
  roleKey: 'snake',
  tickOrder: 62,
  initRoleState: () => ({
    age: 0, length: START_LENGTH, path: [], body: [], beans: [], lockUntil: {},
  }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    if (ctx.ready(ball, BEAN_PERIOD) && rs.beans.length < scaledCount(ctx.state, BEAN_LIMIT)) {
      const spot = randomSpot(ctx, BEAN_MARGIN);
      if (spot) rs.beans.push({ ...spot, color: ctx.randomInt(BEAN_COLORS) });
      ctx.cast(ball);
    }
    recordPath(rs, ball);
    eatBeans(ctx, ball);
    layBody(rs, ball);
    hitWithBody(ctx, ball);
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    Object.assign(ball.roleState, { path: [], body: [], beans: [] });
  },
  getTelemetry(ball) {
    const { length, beans } = ball.roleState;
    return { kind: 'snake', length, beans: beans.length };
  },
};
