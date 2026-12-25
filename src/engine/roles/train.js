// 火车司机：在场上铺一条随机弯曲的铁轨，亮起预警后火车呼啸而过。每发一趟多挂一节车厢，自己碰到火车能搭顺风车。
import { BASE_SPEED, DT } from '../../config/constants.js';
import { enemiesOf, isTouching } from '../rules/targeting.js';

const PERIOD = 450;
const FIRST_DELAY = 150;
const WARN_TICKS = 96;
const TRAIN_SPEED = 720;
const CARS_START = 3;
const CARS_MAX = 10;
const CAR_GAP = 46;
const CAR_RADIUS = 18;

const TRACK_STEP = 20;          // 轨道取样间隔
const CURVE_SAMPLES = 240;
const TRACK_MARGIN = 40;        // 轨道两端伸出场外的距离
const EXIT_SPREAD = 1.4;
const BEND_REGION = 0.8;        // 弯道控制点落在场地中央多大范围内

const HIT_DAMAGE = 16;
const HIT_LOCK_TICKS = 48;
const SLAM_DAMAGE = 2;
const PUSH_TICKS = 30;
const PUSH_SPREAD = 1;

const RIDE_TICKS = 150;
const RIDE_PACE = 1.6;
const RIDE_SHIELD = 4;
const SHIELD_MAX = 12;

function signal(ctx, ball, action, at) {
  ctx.emit('train_run', { ballId: ball.id, action, x: at.x, y: at.y });
}

/** 从场外一侧穿到另一侧的弯道，按固定间隔取样成点列。 */
function layTrack({ rng, state: { width, height } }) {
  const reach = Math.hypot(width, height) / 2 + TRACK_MARGIN;
  const angle = rng.next() * Math.PI * 2;
  const exit = angle + Math.PI + (rng.next() - 0.5) * EXIT_SPREAD;
  const rim = (a) => ({ x: width / 2 + Math.cos(a) * reach, y: height / 2 + Math.sin(a) * reach });
  const [from, to] = [rim(angle), rim(exit)];
  const bend = {
    x: width * (0.5 + (rng.next() - 0.5) * BEND_REGION),
    y: height * (0.5 + (rng.next() - 0.5) * BEND_REGION),
  };
  const points = [from];
  for (let i = 1; i <= CURVE_SAMPLES; i++) {
    const t = i / CURVE_SAMPLES;
    const u = 1 - t;
    const point = {
      x: u * u * from.x + 2 * u * t * bend.x + t * t * to.x,
      y: u * u * from.y + 2 * u * t * bend.y + t * t * to.y,
    };
    const last = points.at(-1);
    if (Math.hypot(point.x - last.x, point.y - last.y) >= TRACK_STEP) points.push(point);
  }
  return points;
}

/** 沿轨道走了 distance 时的位置与朝向；还没上轨或已经驶离返回 null。 */
function placeOnTrack(points, distance) {
  const index = Math.floor(distance / TRACK_STEP);
  if (distance < 0 || index >= points.length - 1) return null;
  const [a, b] = [points[index], points[index + 1]];
  const t = distance / TRACK_STEP - index;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, angle: Math.atan2(b.y - a.y, b.x - a.x) };
}

/** 被撞的敌人顺着车头方向飞出去，带随机偏转。 */
function runOver(ctx, ball, enemy, car) {
  const angle = car.angle + (ctx.rng.next() - 0.5) * PUSH_SPREAD;
  enemy.vx = BASE_SPEED * Math.cos(angle);
  enemy.vy = BASE_SPEED * Math.sin(angle);
  ctx.knockback(enemy, ball, SLAM_DAMAGE, PUSH_TICKS);
  signal(ctx, ball, 'crash', enemy);
  ctx.hit(ball, enemy, HIT_DAMAGE, { kind: 'train_car', reportHit: true });
}

function hopOn(ctx, ball, car) {
  const rs = ball.roleState;
  rs.hasRidden = true;
  rs.rideUntil = ctx.tick + RIDE_TICKS;
  ball.vx = BASE_SPEED * Math.cos(car.angle);
  ball.vy = BASE_SPEED * Math.sin(car.angle);
  ball.shield = Math.max(ball.shield, Math.min(SHIELD_MAX, ball.shield + RIDE_SHIELD));
  signal(ctx, ball, 'ride', ball);
}

function driveTrain(ctx, ball) {
  const rs = ball.roleState;
  const elapsed = ctx.tick - rs.departAt;
  if (elapsed < 0) return;
  if (elapsed === 0) signal(ctx, ball, 'depart', ball);
  const head = elapsed * TRAIN_SPEED * DT;
  rs.train = [];
  for (let i = 0; i < rs.cars; i++) {
    const car = placeOnTrack(rs.track, head - i * CAR_GAP);
    if (car) rs.train.push(car);
  }
  if (!rs.train.length && head > CAR_GAP) {
    Object.assign(rs, { track: [], cars: Math.min(CARS_MAX, rs.cars + 1) });
    return;
  }
  for (const car of rs.train) {
    if (!rs.hasRidden && isTouching(car, CAR_RADIUS, ball, ctx.tick)) hopOn(ctx, ball, car);
    for (const enemy of enemiesOf(ball, ctx.state)) {
      if (rs.lockUntil[enemy.id] > ctx.tick || !isTouching(car, CAR_RADIUS, enemy, ctx.tick)) continue;
      rs.lockUntil[enemy.id] = ctx.tick + HIT_LOCK_TICKS;
      runOver(ctx, ball, enemy, car);
      if (!ball.alive) return;
    }
  }
}

export const trainPlugin = {
  roleKey: 'train',
  tickOrder: 69,
  initRoleState: () => ({
    age: PERIOD - FIRST_DELAY, cars: CARS_START, track: [], train: [], departAt: 0, rideUntil: 0, hasRidden: false, lockUntil: {},
  }),
  getSpeedMultiplier(ball, other, ctx) {
    return ball.roleState.rideUntil > ctx.tick ? RIDE_PACE : 1;
  },
  onTick(ball, ctx) {
    const rs = ball.roleState;
    if (ctx.ready(ball, PERIOD) && !rs.track.length) {
      Object.assign(rs, { track: layTrack(ctx), train: [], departAt: ctx.tick + WARN_TICKS, hasRidden: false });
      ctx.cast(ball);
      signal(ctx, ball, 'lay', ball);
    }
    if (rs.track.length) driveTrain(ctx, ball);
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    Object.assign(ball.roleState, { track: [], train: [] });
  },
  getTelemetry(ball) {
    const { age, cars } = ball.roleState;
    return { kind: 'train', cars, castTicksRemaining: Math.max(0, PERIOD - age) };
  },
};
