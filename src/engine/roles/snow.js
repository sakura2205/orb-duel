// 雪球：越滚越大，个头越大撞人越疼、撞得越远。撞人和挨打都会掉雪，雪堆减速敌人，自己滚过去能捡回来。
import { BALL_RADIUS, BASE_SPEED } from '../../config/constants.js';
import { isOpenSpot } from '../rules/placement.js';
import { angleTo, dist, enemiesOf, isTouching } from '../rules/targeting.js';

const SIZE_START = 2;
const SIZE_MAX = 10;
const GROW_DISTANCE = 260;      // 每滚这么远长大一级
/** 一步移动超过这个距离视为传送，不算滚动。 */
const JUMP_DISTANCE = 40;
const SHELL_PER_SIZE = 2.4;     // 每级让雪壳向外多出的距离
const PACE_PER_SIZE = 0.03;

const DAMAGE_BASE = 3;
const DAMAGE_PER_SIZE = 0.6;
const HIT_LOCK_TICKS = 96;
const PUSH_SPREAD = 0.9;
const PUSH_TICKS_BASE = 12;
const PUSH_TICKS_PER_SIZE = 4;
const SLAM_DAMAGE = 2;
const SMASH_LOSS = 0.5;

const PILES_PER_SMASH = 3;
const PILE_LIMIT = 14;
const PILE_TICKS = 960;
const PILE_RADIUS = 26;
const PILE_MARGIN = 30;
const SCATTER_MIN = 70;
const SCATTER_SPREAD = 130;
const SCATTER_ATTEMPTS = 6;
const PICKUP_DELAY = 60;
const SLOW_TICKS = 6;

function signal(ctx, ball, action, at) {
  ctx.emit('snow_roll', { ballId: ball.id, action, x: at.x, y: at.y });
}

function grow(ctx, ball, amount) {
  const rs = ball.roleState;
  const before = rs.size;
  rs.size = Math.min(SIZE_MAX, before + amount);
  if (before < SIZE_MAX && rs.size === SIZE_MAX) signal(ctx, ball, 'giant', ball);
}

/** 球附近的随机空地；连续找不到时返回 null。 */
function scatterSpot(ctx, ball) {
  for (let i = 0; i < SCATTER_ATTEMPTS; i++) {
    const angle = ctx.rng.next() * Math.PI * 2;
    const reach = SCATTER_MIN + ctx.rng.next() * SCATTER_SPREAD;
    const spot = { x: ball.x + Math.cos(angle) * reach, y: ball.y + Math.sin(angle) * reach };
    if (isOpenSpot(ctx.state, spot, PILE_MARGIN)) return spot;
  }
  return null;
}

/** 掉下来的雪分成几堆，随机散在附近。 */
function dropSnow(ctx, ball, snow, count) {
  const { piles } = ball.roleState;
  for (let i = 0; i < count; i++) {
    const spot = scatterSpot(ctx, ball);
    if (spot) piles.push({ ...spot, snow: snow / count, born: ctx.tick });
  }
  if (piles.length > PILE_LIMIT) piles.splice(0, piles.length - PILE_LIMIT);
}

function roll(ctx, ball) {
  const rs = ball.roleState;
  const moved = rs.last ? dist(rs.last, ball) : 0;
  rs.last = { x: ball.x, y: ball.y };
  if (moved < JUMP_DISTANCE) grow(ctx, ball, moved / GROW_DISTANCE);
}

function tendPiles(ctx, ball, enemies) {
  const { tick } = ctx;
  const rs = ball.roleState;
  rs.piles = rs.piles.filter((pile) => {
    const age = tick - pile.born;
    if (age >= PILE_TICKS) return false;
    if (age >= PICKUP_DELAY && isTouching(pile, PILE_RADIUS, ball, tick)) {
      grow(ctx, ball, pile.snow);
      signal(ctx, ball, 'gather', pile);
      return false;
    }
    for (const enemy of enemies) {
      if (isTouching(pile, PILE_RADIUS - BALL_RADIUS / 2, enemy, tick)) {
        enemy.slowUntil = Math.max(enemy.slowUntil, tick + SLOW_TICKS);
      }
    }
    return true;
  });
}

/** 雪壳碰到的敌人受伤并被撞飞，方向带随机偏转。 */
function smash(ctx, ball, enemies) {
  const rs = ball.roleState;
  for (const enemy of enemies) {
    if (rs.lockUntil[enemy.id] > ctx.tick || !isTouching(ball, BALL_RADIUS + rs.size * SHELL_PER_SIZE, enemy, ctx.tick)) continue;
    rs.lockUntil[enemy.id] = ctx.tick + HIT_LOCK_TICKS;
    const { size } = rs;
    const angle = angleTo(ball, enemy) + (ctx.rng.next() - 0.5) * PUSH_SPREAD;
    enemy.vx = BASE_SPEED * Math.cos(angle);
    enemy.vy = BASE_SPEED * Math.sin(angle);
    ctx.knockback(enemy, ball, SLAM_DAMAGE, PUSH_TICKS_BASE + Math.round(size * PUSH_TICKS_PER_SIZE));
    rs.size = size * (1 - SMASH_LOSS);
    dropSnow(ctx, ball, size * SMASH_LOSS, PILES_PER_SMASH);
    ctx.cast(ball);
    signal(ctx, ball, 'smash', enemy);
    ctx.hit(ball, enemy, Math.round(DAMAGE_BASE + size * DAMAGE_PER_SIZE), { kind: 'snow_smash', reportHit: true });
    if (!ball.alive) return;
  }
}

export const snowPlugin = {
  roleKey: 'snow',
  tickOrder: 67,
  initRoleState: () => ({ size: SIZE_START, last: null, piles: [], lockUntil: {} }),
  getSpeedMultiplier(ball) {
    return 1 + ball.roleState.size * PACE_PER_SIZE;
  },
  onTick(ball, ctx) {
    const enemies = enemiesOf(ball, ctx.state);
    roll(ctx, ball);
    tendPiles(ctx, ball, enemies);
    smash(ctx, ball, enemies);
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  /** 雪壳替自己挡下一半伤害，每挡 1 点掉一级雪。 */
  onBeforeDamage(ball, { amount, isPiercing }, ctx) {
    const rs = ball.roleState;
    const absorbed = isPiercing ? 0 : Math.min(Math.floor(amount / 2), Math.floor(rs.size));
    if (absorbed <= 0) return undefined;
    rs.size -= absorbed;
    dropSnow(ctx, ball, absorbed, 1);
    signal(ctx, ball, 'shed', ball);
    return { amount: amount - absorbed };
  },
  onAfterDamage() {},
  onEliminated(ball) {
    Object.assign(ball.roleState, { size: 0, piles: [] });
  },
  getTelemetry(ball) {
    const { size, piles } = ball.roleState;
    return { kind: 'snow', size: Math.floor(size), piles: piles.length };
  },
};
