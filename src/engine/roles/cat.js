// 猫奴：场上养了一只猫，去哪、做什么都随它的心情，谁路过就挠谁。主人撞到它算撸猫，多半回血，偶尔挨挠。
import { DT } from '../../config/constants.js';
import { bounceInArena } from '../rules/arena.js';
import { randomSpot } from '../rules/placement.js';
import { enemiesOf, isTouching } from '../rules/targeting.js';

const TAU = Math.PI * 2;
const CAT_RADIUS = 17;
const CAT_MARGIN = 40;

/** 每种心情：速度、换方向的间隔、最短时长与随机加长。 */
const MOODS = Object.freeze({
  stroll: Object.freeze({ speed: 170, turnTicks: 70, ticks: 200, extraTicks: 200 }),
  nap: Object.freeze({ speed: 0, turnTicks: 0, ticks: 120, extraTicks: 120 }),
  frenzy: Object.freeze({ speed: 560, turnTicks: 26, ticks: 200, extraTicks: 120 }),
  vase: Object.freeze({ speed: 0, turnTicks: 0, ticks: 78, extraTicks: 0 }),
});
const MOOD_KEYS = Object.keys(MOODS);

const SCRATCH_DAMAGE = 14;
const FRENZY_DAMAGE = 17;
const SCRATCH_LOCK_TICKS = 54;

const PET_LOCK_TICKS = 120;
const PET_HEAL = 6;
const PET_BITE_CHANCE = 0.2;
const PET_BITE_DAMAGE = 2;

const SHARD_COUNT = 10;
const SHARD_SPEED = 400;
const SHARD_TICKS = 72;
const SHARD_RADIUS = 7;
const SHARD_DAMAGE = 7;

function signal(ctx, ball, action, at) {
  ctx.emit('cat_mood', { ballId: ball.id, action, x: at.x, y: at.y });
}

function turn(ctx, cat) {
  const angle = ctx.rng.next() * TAU;
  const { speed } = MOODS[cat.mood];
  cat.vx = Math.cos(angle) * speed;
  cat.vy = Math.sin(angle) * speed;
}

function setMood(ctx, ball, mood) {
  const { cat } = ball.roleState;
  const { ticks, extraTicks } = MOODS[mood];
  Object.assign(cat, { mood, since: ctx.tick, until: ctx.tick + ticks + ctx.randomInt(extraTicks + 1) });
  turn(ctx, cat);
  if (mood !== 'stroll') signal(ctx, ball, mood, cat);
}

/** 花瓶落地，碎片朝四周飞，起始角度随机。 */
function breakVase(ctx, ball) {
  const { cat, shards } = ball.roleState;
  const start = ctx.rng.next() * TAU;
  for (let i = 0; i < SHARD_COUNT; i++) {
    const angle = start + (i / SHARD_COUNT) * TAU;
    shards.push({
      x: cat.x, y: cat.y, vx: Math.cos(angle) * SHARD_SPEED, vy: Math.sin(angle) * SHARD_SPEED, lifeTicks: SHARD_TICKS,
    });
  }
  ctx.cast(ball);
  signal(ctx, ball, 'smash_vase', cat);
}

function moveCat(ctx, ball) {
  const { cat } = ball.roleState;
  if (ctx.tick >= cat.until) {
    if (cat.mood === 'vase') breakVase(ctx, ball);
    setMood(ctx, ball, ctx.pickRandom(MOOD_KEYS.filter((mood) => mood !== cat.mood)));
  }
  const { turnTicks } = MOODS[cat.mood];
  if (turnTicks && (ctx.tick - cat.since) % turnTicks === turnTicks - 1) turn(ctx, cat);
  cat.x += cat.vx * DT;
  cat.y += cat.vy * DT;
  bounceInArena(cat, CAT_RADIUS, ctx.state);
}

/** 路过的敌人挨一爪；把睡着的猫踩醒会让它当场炸毛。 */
function scratch(ctx, ball, enemies) {
  const { cat, lockUntil } = ball.roleState;
  for (const enemy of enemies) {
    if (lockUntil[enemy.id] > ctx.tick || !isTouching(cat, CAT_RADIUS, enemy, ctx.tick)) continue;
    lockUntil[enemy.id] = ctx.tick + SCRATCH_LOCK_TICKS;
    if (cat.mood === 'nap') setMood(ctx, ball, 'frenzy');
    signal(ctx, ball, 'scratch', enemy);
    const damage = cat.mood === 'frenzy' ? FRENZY_DAMAGE : SCRATCH_DAMAGE;
    ctx.hit(ball, enemy, damage, { kind: 'cat_scratch', reportHit: true });
    if (!ball.alive) return;
  }
}

function pet(ctx, ball) {
  const rs = ball.roleState;
  if (rs.petLockUntil > ctx.tick || !isTouching(rs.cat, CAT_RADIUS, ball, ctx.tick)) return;
  rs.petLockUntil = ctx.tick + PET_LOCK_TICKS;
  if (ctx.rng.next() < PET_BITE_CHANCE) {
    signal(ctx, ball, 'grumpy', ball);
    ctx.applyDamage(ball, PET_BITE_DAMAGE, { source: null, kind: 'cat_scratch' });
    return;
  }
  signal(ctx, ball, 'purr', ball);
  ctx.heal(ball, PET_HEAL, 'cat_purr');
}

function flyShards(ctx, ball, enemies) {
  const rs = ball.roleState;
  const flying = [];
  for (const shard of rs.shards) {
    shard.x += shard.vx * DT;
    shard.y += shard.vy * DT;
    bounceInArena(shard, SHARD_RADIUS, ctx.state);
    shard.lifeTicks -= 1;
    const struck = enemies.find((enemy) => isTouching(shard, SHARD_RADIUS, enemy, ctx.tick));
    if (struck) ctx.hit(ball, struck, SHARD_DAMAGE, { kind: 'cat_shard', reportHit: true });
    else if (shard.lifeTicks > 0) flying.push(shard);
    if (!ball.alive) return;
  }
  rs.shards = flying;
}

export const catPlugin = {
  roleKey: 'cat',
  tickOrder: 70,
  initRoleState: () => ({ cat: null, shards: [], lockUntil: {}, petLockUntil: 0 }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    if (!rs.cat) {
      const { x, y } = randomSpot(ctx, CAT_MARGIN) ?? ball;
      rs.cat = { x, y, vx: 0, vy: 0, mood: 'stroll', since: 0, until: 0 };
      setMood(ctx, ball, 'stroll');
    }
    const enemies = enemiesOf(ball, ctx.state);
    moveCat(ctx, ball);
    scratch(ctx, ball, enemies);
    if (ball.alive) pet(ctx, ball);
    if (ball.alive) flyShards(ctx, ball, enemies);
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    Object.assign(ball.roleState, { cat: null, shards: [] });
  },
  getTelemetry(ball) {
    return { kind: 'cat', mood: ball.roleState.cat?.mood ?? 'stroll' };
  },
};
