// 火山：扎根不动，向四周抛熔岩、朝随机方向推熔岩流；残血时升起三座小火山，并与它们连成地脉引发地震。
// 小火山是同一套技能的缩小版，只是不会再召唤和连地脉。
import { BOSS_UNIT_BY_KEY, CRATER_SCALE } from '../../config/bosses.js';
import { BALL_RADIUS } from '../../config/constants.js';
import { toss } from '../rules/airborne.js';
import { finalizeDeath } from '../rules/damage.js';
import { pourStream, throwBomb } from '../rules/lava.js';
import { randomSpot } from '../rules/placement.js';
import { dist, distToSegment, enemiesOf } from '../rules/targeting.js';
import { spawnBall } from '../state.js';

const ERUPT_PERIOD = 360;
const ERUPT_FIRST = 180;
const BOMBS = 4;
const BOMB_REACH_MIN = 40;          // 从山体边缘算起
const BOMB_REACH_SPREAD = 340;
const BOMB_ATTEMPTS = 8;

const STREAM_PERIOD = 1080;
const STREAM_FIRST = 780;
const STREAM_WARNING_TICKS = 84;

const AWAKEN_RATIO = 0.35;
const CRATERS = 3;
const CRATER_GAP = 150;
const CRATER_ATTEMPTS = 24;

const QUAKE_PERIOD = 960;
const QUAKE_FIRST = 420;
const QUAKE_WARNING_TICKS = 108;
const QUAKE_HALF_WIDTH = 40;

const CREEP_SPEED = 0.03;           // 每 tick 的挪动距离
const CREEP_RANGE = 26;

function signal(ctx, ball, action, at = ball) {
  ctx.emit('volcano_erupt', { ballId: ball.id, action, x: at.x, y: at.y });
}

const cratersOf = (state) => state.balls.filter((ball) => ball.alive && ball.roleKey === 'crater');

function erupt(ctx, ball, scale) {
  const { state, rng } = ctx;
  for (let i = 0; i < BOMBS; i++) {
    for (let attempt = 0; attempt < BOMB_ATTEMPTS; attempt++) {
      const angle = rng.next() * Math.PI * 2;
      const reach = ball.radius + (BOMB_REACH_MIN + rng.next() * BOMB_REACH_SPREAD) * scale;
      const x = ball.x + Math.cos(angle) * reach;
      const y = ball.y + Math.sin(angle) * reach;
      if (x < 0 || y < 0 || x > state.width || y > state.height) continue;
      throwBomb(ctx, ball, { x, y }, scale);
      break;
    }
  }
  ctx.cast(ball);
  signal(ctx, ball, 'erupt');
}

function tickStream(ctx, ball, scale) {
  const rs = ball.roleState;
  if (rs.streamAngle === null) {
    rs.streamIn -= 1;
    if (rs.streamIn <= STREAM_WARNING_TICKS) rs.streamAngle = ctx.rng.next() * Math.PI * 2;
    return;
  }
  rs.streamIn -= 1;
  if (rs.streamIn > 0) return;
  pourStream(ctx, ball, rs.streamAngle, scale);
  ctx.cast(ball);
  signal(ctx, ball, 'stream');
  Object.assign(rs, { streamAngle: null, streamIn: STREAM_PERIOD });
}

/** 离山体和其他小火山都够远的随机空地；场地太挤时取试过的最远处。 */
function craterSpot(ctx) {
  const { radius } = BOSS_UNIT_BY_KEY.crater;
  const rooted = ctx.state.balls.filter((ball) => ball.alive && ball.anchor);
  const room = (spot) => Math.min(...rooted.map((ball) => dist(spot, ball)));
  let best = null;
  for (let i = 0; i < CRATER_ATTEMPTS; i++) {
    const spot = randomSpot(ctx, radius + BALL_RADIUS);
    if (!spot) continue;
    if (room(spot) >= CRATER_GAP) return spot;
    if (!best || room(spot) > room(best)) best = spot;
  }
  return best;
}

function awaken(ctx, ball) {
  const { state } = ctx;
  ball.roleState.awake = true;
  signal(ctx, ball, 'awaken');
  for (let i = 0; i < CRATERS; i++) {
    const spot = craterSpot(ctx);
    if (!spot) return;
    const crater = spawnBall(ctx, {
      roleKey: 'crater', factionId: ball.factionId, slotIndex: state.balls.length,
      hp: Math.round(ball.maxHp * BOSS_UNIT_BY_KEY.crater.hpRatio),
    }, spot);
    signal(ctx, crater, 'rise');
  }
}

/** 地脉先亮起预警，再沿每条连线震一次；站在连线上的球被掀飞。 */
function tickQuake(ctx, ball) {
  const rs = ball.roleState;
  const craters = cratersOf(ctx.state);
  if (!craters.length) {
    rs.quakeIn = QUAKE_FIRST;
    return;
  }
  rs.quakeIn -= 1;
  if (rs.quakeIn === QUAKE_WARNING_TICKS) signal(ctx, ball, 'link');
  if (rs.quakeIn > 0) return;
  rs.quakeIn = QUAKE_PERIOD;
  rs.quakedAt = ctx.tick;
  signal(ctx, ball, 'quake');
  for (const enemy of enemiesOf(ball, ctx.state)) {
    if (enemy.phaseUntil > ctx.tick) continue;
    if (craters.some((crater) => distToSegment(enemy, ball, crater) <= QUAKE_HALF_WIDTH + BALL_RADIUS)) toss(ctx, enemy);
  }
}

/** 山体在出生点附近极慢地挪动，走到头就换个随机方向。 */
function creep(ctx, ball) {
  const rs = ball.roleState;
  const x = ball.anchor.x + Math.cos(rs.heading) * CREEP_SPEED;
  const y = ball.anchor.y + Math.sin(rs.heading) * CREEP_SPEED;
  if (Math.hypot(x - rs.homeX, y - rs.homeY) > CREEP_RANGE) rs.heading = ctx.rng.next() * Math.PI * 2;
  else ball.anchor = { x, y };
}

function createVolcano(roleKey, tickOrder, scale) {
  const isMain = scale === 1;
  return Object.freeze({
    roleKey,
    tickOrder,
    initRoleState: (ball) => ({
      age: ERUPT_PERIOD - ERUPT_FIRST, lastAt: -1, homeX: ball.x, homeY: ball.y, heading: 0,
      streamIn: STREAM_FIRST, streamAngle: null,
      ...(isMain ? { awake: false, quakeIn: QUAKE_FIRST, quakedAt: null } : {}),
    }),
    onTick(ball, ctx) {
      const rs = ball.roleState;
      if (isMain && !rs.awake && ball.hp < ball.maxHp * AWAKEN_RATIO) awaken(ctx, ball);
      if (ball.frozenTicks > 0 || ball.stasisUntil > ctx.tick) return;
      creep(ctx, ball);
      rs.age += 1;
      if (rs.age >= ERUPT_PERIOD) {
        rs.age = 0;
        erupt(ctx, ball, scale);
      }
      tickStream(ctx, ball, scale);
      if (isMain && rs.awake) tickQuake(ctx, ball);
    },
    onWallBounce: () => 0,
    onBallCollision() {},
    onBeforeDamage() {},
    onAfterDamage() {},
    /** 本体倒下，小火山一起熄灭。 */
    onEliminated(ball, ctx) {
      if (!isMain) return;
      for (const crater of cratersOf(ctx.state)) {
        crater.hp = 0;
        finalizeDeath(ctx, crater, null);
      }
    },
    getTelemetry: ({ roleState: rs }) => ({
      kind: roleKey,
      awake: Boolean(rs.awake),
      castTicksRemaining: Math.max(0, ERUPT_PERIOD - rs.age),
      streamTicksRemaining: Math.max(0, rs.streamIn),
      quakeTicksRemaining: rs.awake ? Math.max(0, rs.quakeIn) : 0,
    }),
  });
}

export const BOSS_PLUGINS = Object.freeze({
  volcano: createVolcano('volcano', 200, 1),
  crater: createVolcano('crater', 201, CRATER_SCALE),
});
