// 火山的岩浆：空中的熔岩弹、落地的岩浆滩与平推的熔岩流，冷却后变成可以撞碎的岩壳。
// 全部存放在 entities.lava，kind 依次为 bomb → pool → crust 或 stream → crust。
import { BASE_SPEED, BALL_RADIUS, DT } from '../../config/constants.js';
import { isInside } from './arena.js';
import { dist, enemiesOf, isTouching } from './targeting.js';
import { coversBall, crumble } from './terrain.js';

const BOMB_TICKS = 108;
const BOMB_DAMAGE = 8;
const POOL_RADIUS = 46;

const STREAM_SPEED = 380;
const STREAM_HALF_WIDTH = 30;
const STREAM_DAMAGE = 12;
const STREAM_SHOVE_SPREAD = 0.9;
const REACH_STEP = 8;

const MOLTEN_TICKS = 480;
const BURN_PERIOD_TICKS = 60;
const BURN_DAMAGE = 2;

/** 岩壳比岩浆小一圈，给小球留出绕行的空隙。 */
const CRUST_RATIO = 0.72;
/** 岩壳太多会把场地堵死，超出时最旧的先碎。 */
const CRUST_LIMIT = 14;

function signal(ctx, { ownerId }, action, { x, y }) {
  ctx.emit('volcano_erupt', { ballId: ownerId, action, x, y });
}

/** 抛出一枚熔岩弹，scale 同时折算伤害与范围。 */
export function throwBomb(ctx, owner, target, scale) {
  ctx.spawnEntity('lava', {
    kind: 'bomb', ownerId: owner.id, scale,
    fromX: owner.x, fromY: owner.y, x: target.x, y: target.y, r: POOL_RADIUS * scale,
  }, BOMB_TICKS);
}

function reachOf({ width, height, edges }, { x, y }, angle) {
  const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
  let reach = 0;
  for (;;) {
    const [px, py] = [x + dx * (reach + REACH_STEP), y + dy * (reach + REACH_STEP)];
    if (px < 0 || py < 0 || px > width || py > height || !isInside(edges, px, py, 0)) return reach;
    reach += REACH_STEP;
  }
}

/** 从 owner 脚下朝 angle 推出一条熔岩流；本体一路推到场边。 */
export function pourStream(ctx, owner, angle, scale) {
  const { x, y } = owner;
  ctx.spawnEntity('lava', {
    kind: 'stream', ownerId: owner.id, scale,
    fromX: x, fromY: y, x, y, angle, halfX: 0, halfY: STREAM_HALF_WIDTH * scale,
    reach: reachOf(ctx.state, owner, angle) * scale, flowing: true, hitIds: {},
  });
}

function landBomb(ctx, bomb, owner) {
  signal(ctx, bomb, 'splash', bomb);
  for (const enemy of enemiesOf(owner, ctx.state)) {
    if (isTouching(bomb, bomb.r, enemy, ctx.tick)) {
      ctx.applyImpact(enemy, Math.ceil(BOMB_DAMAGE * bomb.scale), owner, { kind: 'volcano_bomb' });
    }
  }
  Object.assign(bomb, { kind: 'pool', born: ctx.tick, life: MOLTEN_TICKS });
}

function advanceStream(ctx, stream, owner) {
  const [dx, dy] = [Math.cos(stream.angle), Math.sin(stream.angle)];
  const length = Math.min(stream.reach, stream.halfX * 2 + STREAM_SPEED * DT);
  Object.assign(stream, {
    x: stream.fromX + (dx * length) / 2, y: stream.fromY + (dy * length) / 2, halfX: length / 2,
  });
  const front = { x: stream.fromX + dx * length, y: stream.fromY + dy * length };
  for (const enemy of enemiesOf(owner, ctx.state)) {
    if (stream.hitIds[enemy.id] || enemy.phaseUntil > ctx.tick) continue;
    if (dist(front, enemy) > stream.halfY + BALL_RADIUS) continue;
    stream.hitIds[enemy.id] = true;
    const angle = stream.angle + (ctx.rng.next() - 0.5) * STREAM_SHOVE_SPREAD;
    enemy.vx = BASE_SPEED * Math.cos(angle);
    enemy.vy = BASE_SPEED * Math.sin(angle);
    ctx.applyImpact(enemy, Math.ceil(STREAM_DAMAGE * stream.scale), owner, { kind: 'volcano_stream' });
  }
  if (length >= stream.reach) Object.assign(stream, { flowing: false, born: ctx.tick, life: MOLTEN_TICKS });
}

function cool(record) {
  const { r, halfX, halfY } = record;
  Object.assign(record, r
    ? { r: r * CRUST_RATIO }
    : { halfX, halfY: halfY * CRUST_RATIO });
  Object.assign(record, { kind: 'crust', life: Number.MAX_SAFE_INTEGER, hits: 0 });
}

/** 踩在岩浆上每半秒扣一次血；同时踩着几片时只按最烫的一片算。 */
function burn(ctx, molten) {
  for (const ball of ctx.state.balls) {
    if (!ball.alive || ball.phaseUntil > ctx.tick) continue;
    let hottest = null;
    for (const record of molten) {
      if (ctx.ballById(record.ownerId).factionId === ball.factionId || !coversBall(record, ball)) continue;
      if (!hottest || record.scale > hottest.scale) hottest = record;
    }
    if (hottest) {
      ctx.applyImpact(ball, Math.ceil(BURN_DAMAGE * hottest.scale), ctx.ballById(hottest.ownerId), { kind: 'volcano_lava' });
    }
  }
}

export function advanceLava(ctx) {
  const { state, tick } = ctx;
  const { lava } = state.entities;
  if (!lava.length) return;
  for (const record of [...lava]) {
    const owner = ctx.ballById(record.ownerId);
    const expired = tick - record.born >= record.life;
    if (record.kind === 'stream' && record.flowing) advanceStream(ctx, record, owner);
    else if (expired && record.kind === 'bomb') landBomb(ctx, record, owner);
    else if (expired) cool(record);
  }
  if (tick % BURN_PERIOD_TICKS === 0) {
    burn(ctx, lava.filter(({ kind }) => kind === 'pool' || kind === 'stream'));
  }
  const crusts = lava.filter(({ kind }) => kind === 'crust');
  for (const crust of crusts.slice(0, Math.max(0, crusts.length - CRUST_LIMIT))) crumble(ctx, crust);
}
