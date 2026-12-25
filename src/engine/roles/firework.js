import { BALL_RADIUS, DT } from '../../config/constants.js';
import { bounceInArena } from '../rules/arena.js';
import { spotNearEnemy } from '../rules/placement.js';
import { angleTo, dist, enemiesOf, isTouching } from '../rules/targeting.js';

const TAU = Math.PI * 2;
const PERIOD = 300;
const MAX_ROCKETS = 3;          // 每轮 1～3 枚
const ROCKET_SPEED = 520;
const MIN_FLIGHT_TICKS = 42;
const EXTRA_FLIGHT_TICKS = 90;
const ROCKET_RADIUS = 10;
const HUES = 6;
// 伪随机：一轮里有一枚飞向敌人附近的概率从零起，每空一轮加两成半，打中后重置。
const LUCK_STEP = 0.25;
const NEAR_SPREAD = 110;
const NEAR_FLIGHT_MIN_TICKS = 12;

const SPARK_RADIUS = 6;
const SPARK_DAMAGE = 5;
const SPARK_HITS_PER_BURST = 3; // 同一朵烟花对同一敌人最多命中 3 次
const SPARK_DRAG = 0.978;

const DUD_RADIUS = 14;
const DUD_TICKS = 840;
const DUD_ARM_TICKS = 60;
const DUD_BLAST_RADIUS = 80;
const DUD_DAMAGE = 14;
const DUD_SELF_DAMAGE = 7;

const SHAPES = Object.freeze(['ring', 'cross', 'spiral', 'dud']);

function signal(ctx, ball, action, at) {
  ctx.emit('firework_burst', { ballId: ball.id, action, x: at.x, y: at.y });
}

function spawnSpark(rs, burst, angle, speed, life) {
  rs.sparks.push({
    x: burst.x,
    y: burst.y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    lifeTicks: life,
    maxLife: life,
    burstId: burst.id,
    hue: burst.hue,
  });
}

/** 四种绽放形状；哑弹掉在地上等人来踩。 */
const BURSTS = Object.freeze({
  ring(rs, burst) {
    for (let i = 0; i < 16; i++) spawnSpark(rs, burst, burst.angle + (i * TAU) / 16, 430, 72);
  },
  cross(rs, burst) {
    for (let arm = 0; arm < 4; arm++) {
      for (let k = 1; k <= 5; k++) spawnSpark(rs, burst, burst.angle + (arm * TAU) / 4, 130 * k, 80);
    }
  },
  spiral(rs, burst) {
    rs.spinners.push({ ...burst, left: 24 });
  },
  dud(rs, burst, tick) {
    rs.duds.push({ x: burst.x, y: burst.y, angle: burst.angle, hue: burst.hue, born: tick });
  },
});

function burstRocket(ctx, ball, rocket) {
  const rs = ball.roleState;
  const shape = ctx.pickRandom(SHAPES);
  rs.burstSeq += 1;
  const burst = {
    id: rs.burstSeq, x: rocket.x, y: rocket.y, hue: rocket.hue, angle: ctx.rng.next() * TAU,
  };
  BURSTS[shape](rs, burst, ctx.tick);
  signal(ctx, ball, shape, burst);
}

/** 发射一枚烟花；给出落点就朝那里飞，否则方向与远近都随机。 */
function launchRocket(ctx, ball, spot) {
  const angle = spot ? angleTo(ball, spot) : ctx.rng.next() * TAU;
  const fuseTicks = spot
    ? Math.max(NEAR_FLIGHT_MIN_TICKS, Math.round(dist(ball, spot) / (ROCKET_SPEED * DT)))
    : MIN_FLIGHT_TICKS + ctx.randomInt(EXTRA_FLIGHT_TICKS);
  ball.roleState.rockets.push({
    x: ball.x,
    y: ball.y,
    vx: Math.cos(angle) * ROCKET_SPEED,
    vy: Math.sin(angle) * ROCKET_SPEED,
    fuseTicks,
    hue: ctx.randomInt(HUES),
  });
}

/** 打出一轮；上一轮谁也没打中，这一轮就更容易有一枚飞向敌人附近。 */
function launchVolley(ctx, ball) {
  const rs = ball.roleState;
  rs.luck = rs.hasScored ? 0 : Math.min(1, rs.luck + LUCK_STEP);
  rs.hasScored = false;
  const isLucky = ctx.rng.next() < rs.luck;
  const count = 1 + ctx.randomInt(MAX_ROCKETS);
  for (let i = 0; i < count; i++) {
    launchRocket(ctx, ball, isLucky && i === 0 ? spotNearEnemy(ctx, ball, NEAR_SPREAD, ROCKET_RADIUS) : null);
  }
  ctx.cast(ball);
  signal(ctx, ball, 'launch', ball);
}

function flyRockets(ctx, ball, enemies) {
  const rs = ball.roleState;
  const flying = [];
  for (const rocket of rs.rockets) {
    rocket.x += rocket.vx * DT;
    rocket.y += rocket.vy * DT;
    bounceInArena(rocket, ROCKET_RADIUS, ctx.state);
    rocket.fuseTicks -= 1;
    const bumped = enemies.some((enemy) => isTouching(rocket, ROCKET_RADIUS, enemy, ctx.tick));
    if (bumped || rocket.fuseTicks <= 0) burstRocket(ctx, ball, rocket);
    else flying.push(rocket);
  }
  rs.rockets = flying;
}

function spinSpirals(rs, tick) {
  for (const spinner of rs.spinners) {
    if (tick % 2) continue;
    spawnSpark(rs, spinner, spinner.angle, 400, 78);
    spinner.angle += 0.5;
    spinner.left -= 1;
  }
  rs.spinners = rs.spinners.filter((spinner) => spinner.left > 0);
}

function flySparks(ctx, ball, enemies) {
  const rs = ball.roleState;
  const flying = [];
  for (const spark of rs.sparks) {
    spark.x += spark.vx * DT;
    spark.y += spark.vy * DT;
    spark.vx *= SPARK_DRAG;
    spark.vy *= SPARK_DRAG;
    spark.lifeTicks -= 1;
    if (spark.lifeTicks <= 0) continue;
    const target = enemies.find((enemy) => isTouching(spark, SPARK_RADIUS, enemy, ctx.tick)
      && (rs.sparkHits[`${spark.burstId}:${enemy.id}`] ?? 0) < SPARK_HITS_PER_BURST);
    if (!target) {
      flying.push(spark);
      continue;
    }
    const key = `${spark.burstId}:${target.id}`;
    rs.sparkHits[key] = (rs.sparkHits[key] ?? 0) + 1;
    rs.hasScored = true;
    ctx.hit(ball, target, SPARK_DAMAGE, { kind: 'firework_spark', reportHit: true });
    if (!ball.alive) return;
  }
  rs.sparks = flying;
  if (!flying.length && !rs.spinners.length) rs.sparkHits = {};
}

function checkDuds(ctx, ball) {
  const rs = ball.roleState;
  const { state, tick } = ctx;
  const resting = [];
  for (const dud of rs.duds) {
    const age = tick - dud.born;
    if (age >= DUD_TICKS) continue;
    const stepped = age >= DUD_ARM_TICKS
      && state.balls.some((walker) => isTouching(dud, DUD_RADIUS, walker, tick));
    if (!stepped) {
      resting.push(dud);
      continue;
    }
    signal(ctx, ball, 'dud_blast', dud);
    const dealt = ctx.blast(ball, dud, DUD_BLAST_RADIUS, DUD_DAMAGE, {
      kind: 'firework_dud', variant: 'firework_dud', reportHit: true,
    });
    if (dealt > 0) rs.hasScored = true;
    if (ball.alive && dist(ball, dud) <= DUD_BLAST_RADIUS + BALL_RADIUS) {
      ctx.applyDamage(ball, DUD_SELF_DAMAGE, { source: null, kind: 'firework_dud' });
    }
    if (!ball.alive) return;
  }
  rs.duds = resting;
}

export const fireworkPlugin = {
  roleKey: 'firework',
  tickOrder: 61,
  initRoleState: () => ({
    age: 180, rockets: [], spinners: [], sparks: [], duds: [], sparkHits: {}, burstSeq: 0,
    luck: 0, hasScored: true,
  }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const enemies = enemiesOf(ball, ctx.state);

    if (ctx.ready(ball, PERIOD) && enemies.length) launchVolley(ctx, ball);

    flyRockets(ctx, ball, enemies);
    spinSpirals(rs, ctx.tick);
    flySparks(ctx, ball, enemies);
    if (ball.alive) checkDuds(ctx, ball);
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    Object.assign(ball.roleState, { rockets: [], spinners: [], sparks: [], duds: [], sparkHits: {} });
  },
  getTelemetry(ball) {
    const rs = ball.roleState;
    return {
      kind: 'firework',
      rockets: rs.rockets.length,
      duds: rs.duds.length,
      castTicksRemaining: Math.max(0, PERIOD - rs.age),
    };
  },
};
