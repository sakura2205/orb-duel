// 随机道具规则：定时刷新、过期消失、碰到即生效。刷新时间、位置和种类都由对局种子决定。
import { SHIELD_MAX } from '../../config/balance.js';
import { BALL_RADIUS } from '../../config/constants.js';
import {
  ITEM_BY_KEY,
  ITEM_CATALOG,
  ITEM_INTERVAL_MIN_TICKS,
  ITEM_INTERVAL_SPREAD_TICKS,
  ITEM_LIFE_TICKS,
  ITEM_LIMIT,
  ITEM_RADIUS,
} from '../../config/items.js';
import { dist } from './targeting.js';
import { isInside } from './arena.js';
import { isClear } from './terrain.js';

const EDGE_MARGIN = 40;
const PLACE_ATTEMPTS = 12;

const EFFECTS = {
  heal: (ctx, ball, item) => ctx.heal(ball, item.amount, 'item_heal'),
  shield: (_ctx, ball, item) => {
    ball.shield = Math.max(ball.shield, Math.min(SHIELD_MAX, ball.shield + item.amount));
  },
  haste: (ctx, ball, item) => { ball.hasteUntil = ctx.tick + item.ticks; },
  power: (ctx, ball, item) => { ball.powerUntil = ctx.tick + item.ticks; },
  star: (ctx, ball, item) => { ball.furyUntil = Math.max(ball.furyUntil, ctx.tick + item.ticks); },
};

function spawn(ctx) {
  const { rng, state } = ctx;
  for (let i = 0; i < PLACE_ATTEMPTS; i++) {
    const x = EDGE_MARGIN + rng.next() * (state.width - 2 * EDGE_MARGIN);
    const y = EDGE_MARGIN + rng.next() * (state.height - 2 * EDGE_MARGIN);
    if (!isClear(state.terrain, x, y, ITEM_RADIUS) || !isInside(state.edges, x, y, EDGE_MARGIN)) continue;
    ctx.spawnEntity('pickups', { kind: ctx.pickRandom(ITEM_CATALOG).key, x, y }, ITEM_LIFE_TICKS);
    return;
  }
}

function collect(ctx, pickup) {
  const taker = ctx.state.balls.find((ball) => ball.alive && ball.phaseUntil <= ctx.tick
    && dist(ball, pickup) <= BALL_RADIUS + ITEM_RADIUS);
  if (!taker) return false;
  ctx.emit('item_pickup', { ballId: taker.id, item: pickup.kind, x: pickup.x, y: pickup.y });
  EFFECTS[pickup.kind](ctx, taker, ITEM_BY_KEY[pickup.kind]);
  return true;
}

export function updatePickups(ctx) {
  const { state, tick } = ctx;
  if (!state.itemsEnabled) return;
  state.entities.pickups = state.entities.pickups.filter(
    (pickup) => tick - pickup.born < pickup.life && !collect(ctx, pickup),
  );
  if (tick < state.nextItemTick) return;
  state.nextItemTick = tick + ITEM_INTERVAL_MIN_TICKS + ctx.randomInt(ITEM_INTERVAL_SPREAD_TICKS);
  if (state.entities.pickups.length < ITEM_LIMIT) spawn(ctx);
}
