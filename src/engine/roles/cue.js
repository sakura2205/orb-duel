// 台球手：在自己前进方向的前方摆出一堆彩球，自己当母球撞散它们；滚动的彩球按号码伤人，伤不到自己。
import { DT } from '../../config/constants.js';
import { bounceInArena } from '../rules/arena.js';
import { isOpenSpot } from '../rules/placement.js';
import { dist, isEnemy, isTouching } from '../rules/targeting.js';
import { bounceBodyOffSolids } from '../rules/terrain.js';

const PERIOD = 450;
const BALL_LIMIT = 18;
const LIFE_TICKS = 1500;
const RADIUS = 13;
const RACK_GAP = 2 * RADIUS + 1;
const RACK_MARGIN = 50;
const RACK_AHEAD_MIN = 100;     // 离球心的距离，每次随机
const RACK_AHEAD_SPREAD = 70;
const RACK_ROWS = 3;            // 1 + 2 + 3 共六颗
const BLACK = 8;

const DRAG = 0.995;
const REST_SPEED = 30;
const HIT_SPEED = 110;          // 滚得够快才会伤人
const SPEED_MAX = 900;
const CUE_POWER = 3;            // 台球手撞球的力道
const NUDGE_POWER = 1.6;        // 其他球碰到彩球的力道
const RESTITUTION = 0.96;

const speedOf = ({ vx, vy }) => Math.hypot(vx, vy);

function signal(ctx, ball, action, at) {
  ctx.emit('cue_shot', { ballId: ball.id, action, x: at.x, y: at.y });
}

/** 黑 8 与五颗随机号码打乱后摆成三角形，尖角朝着台球手。 */
function rackUp(ctx, center, angle) {
  const pool = [1, 2, 3, 4, 5, 6, 7];
  const numbers = [BLACK];
  while (numbers.length < 6) numbers.push(...pool.splice(ctx.randomInt(pool.length), 1));
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const balls = [];
  for (let row = 0; row < RACK_ROWS; row++) {
    for (let i = 0; i <= row; i++) {
      const along = (row - 1) * RACK_GAP * 0.87;
      const across = (i - row / 2) * RACK_GAP;
      const [number] = numbers.splice(ctx.randomInt(numbers.length), 1);
      balls.push({
        number,
        x: center.x + cos * along - sin * across,
        y: center.y + sin * along + cos * across,
        vx: 0,
        vy: 0,
        born: ctx.tick,
      });
    }
  }
  return balls;
}

/** 在前进方向上摆球；前方没有空地时返回 false，留到下一刻再试。 */
function placeRack(ctx, ball) {
  const rs = ball.roleState;
  const heading = Math.atan2(ball.vy, ball.vx);
  const ahead = RACK_AHEAD_MIN + ctx.rng.next() * RACK_AHEAD_SPREAD;
  const spot = { x: ball.x + Math.cos(heading) * ahead, y: ball.y + Math.sin(heading) * ahead };
  if (!isOpenSpot(ctx.state, spot, RACK_MARGIN)) return false;
  rs.shots = [...rs.shots, ...rackUp(ctx, spot, heading)].slice(-BALL_LIMIT);
  ctx.cast(ball);
  signal(ctx, ball, 'rack', spot);
  return true;
}

/** 两颗彩球弹性碰撞：分开重叠并交换法线方向的速度。 */
function collide(a, b) {
  const gap = dist(a, b);
  if (gap >= 2 * RADIUS) return;
  const nx = gap ? (b.x - a.x) / gap : 1;
  const ny = gap ? (b.y - a.y) / gap : 0;
  const push = RADIUS - gap / 2;
  a.x -= nx * push;
  a.y -= ny * push;
  b.x += nx * push;
  b.y += ny * push;
  const approach = ((a.vx - b.vx) * nx + (a.vy - b.vy) * ny) * RESTITUTION;
  if (approach <= 0) return;
  a.vx -= approach * nx;
  a.vy -= approach * ny;
  b.vx += approach * nx;
  b.vy += approach * ny;
}

/** 球把彩球顶开：彩球推到球外，沿法线弹走。真正撞出去时返回 true。 */
function knock(shot, walker, power) {
  const gap = dist(shot, walker);
  const nx = gap ? (shot.x - walker.x) / gap : 1;
  const ny = gap ? (shot.y - walker.y) / gap : 0;
  shot.x = walker.x + nx * (walker.radius + RADIUS);
  shot.y = walker.y + ny * (walker.radius + RADIUS);
  const approach = (walker.vx - shot.vx) * nx + (walker.vy - shot.vy) * ny;
  if (approach <= 0) return false;
  shot.vx += nx * approach * power;
  shot.vy += ny * approach * power;
  const speed = speedOf(shot);
  if (speed > SPEED_MAX) {
    shot.vx *= SPEED_MAX / speed;
    shot.vy *= SPEED_MAX / speed;
  }
  return true;
}

function roll(ctx, shot) {
  const speed = speedOf(shot);
  if (speed < REST_SPEED) {
    shot.vx = 0;
    shot.vy = 0;
  }
  shot.x += shot.vx * DT;
  shot.y += shot.vy * DT;
  shot.vx *= DRAG;
  shot.vy *= DRAG;
  bounceBodyOffSolids(ctx, shot, RADIUS);
  bounceInArena(shot, RADIUS, ctx.state);
}

/** 彩球与场上各球的接触；打中敌人后离场，返回 false。 */
function meetWalkers(ctx, ball, shot) {
  for (const walker of ctx.state.balls) {
    if (!isTouching(shot, RADIUS, walker, ctx.tick)) continue;
    if (isEnemy(ball, walker) && speedOf(shot) >= HIT_SPEED) {
      signal(ctx, ball, shot.number === BLACK ? 'black' : 'pot', shot);
      ctx.hit(ball, walker, shot.number, { kind: 'cue_ball', reportHit: true });
      return false;
    }
    if (knock(shot, walker, walker === ball ? CUE_POWER : NUDGE_POWER) && walker === ball
      && ctx.tick >= ball.roleState.quietUntil) {
      ball.roleState.quietUntil = ctx.tick + 60;
      signal(ctx, ball, 'break', shot);
    }
  }
  return true;
}

export const cuePlugin = {
  roleKey: 'cue',
  tickOrder: 63,
  initRoleState: () => ({ age: 330, shots: [], quietUntil: 0 }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    if (ctx.ready(ball, PERIOD) && !placeRack(ctx, ball)) rs.age = PERIOD;
    for (const shot of rs.shots) roll(ctx, shot);
    rs.shots.forEach((a, i) => rs.shots.slice(i + 1).forEach((b) => collide(a, b)));
    const rolling = [];
    for (const shot of rs.shots) {
      if (ctx.tick - shot.born < LIFE_TICKS && meetWalkers(ctx, ball, shot)) rolling.push(shot);
      if (!ball.alive) return;
    }
    rs.shots = rolling;
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.shots = [];
  },
  getTelemetry(ball) {
    const { age, shots } = ball.roleState;
    return { kind: 'cue', shots: shots.length, castTicksRemaining: Math.max(0, PERIOD - age) };
  },
};
