// 厨师：捡满三样食材就开锅。三样相同是大餐，全场喷火；乱搭就是黑暗料理，效果随机，可能回血也可能炸锅。
import { BALL_RADIUS, DT } from '../../config/constants.js';
import { bounceInArena } from '../rules/arena.js';
import { randomSpot, scaledCount } from '../rules/placement.js';
import { dist, enemiesOf, isTouching } from '../rules/targeting.js';

const TAU = Math.PI * 2;
const FOOD_PERIOD = 45;
const FOOD_LIMIT = 14;
const FOOD_RADIUS = 22;
const FOOD_MARGIN = 34;
const FOODS = Object.freeze(['chili', 'fish', 'mushroom']);
const RECIPE_SIZE = 3;
const COOK_TICKS = 48;

const FLAME_RADIUS = 11;
const FLAME_DAMAGE = 7;
const FLAME_SPEED = 400;
const FLAME_TICKS = 168;
const FLAME_HITS = 3;           // 同一道菜的火对同一敌人最多命中 3 次
const FEAST_WAVES = 4;
const FEAST_FLAMES = 14;
const FEAST_GAP_TICKS = 16;
const SPRAY_FLAMES = 12;

const HEAL = 14;
const SHIELD = 8;
const SHIELD_LIMIT = 16;
const BOOM_RADIUS = 200;
const BOOM_DAMAGE = 20;
const BOOM_SELF_DAMAGE = 3;

function signal(ctx, ball, action, at = ball) {
  ctx.emit('chef_cook', { ballId: ball.id, action, x: at.x, y: at.y });
}

function spitFlames(ctx, ball, count) {
  const offset = ctx.rng.next() * TAU;
  for (let i = 0; i < count; i++) {
    const angle = offset + (i * TAU) / count + (ctx.rng.next() - 0.5) * 0.3;
    ball.roleState.flames.push({
      x: ball.x,
      y: ball.y,
      vx: Math.cos(angle) * FLAME_SPEED,
      vy: Math.sin(angle) * FLAME_SPEED,
      lifeTicks: FLAME_TICKS,
    });
  }
}

/** 黑暗料理的四种下场，等概率抽一种。 */
const SURPRISES = Object.freeze({
  heal(ctx, ball) {
    ctx.heal(ball, HEAL, 'chef_meal');
  },
  shield(ctx, ball) {
    ball.shield = Math.max(ball.shield, Math.min(SHIELD_LIMIT, ball.shield + SHIELD));
  },
  spray(ctx, ball) {
    spitFlames(ctx, ball, SPRAY_FLAMES);
  },
  boom(ctx, ball) {
    ctx.blast(ball, ball, BOOM_RADIUS, BOOM_DAMAGE, { kind: 'chef_boom', variant: 'chef_boom', reportHit: true });
    if (ball.alive) ctx.applyDamage(ball, BOOM_SELF_DAMAGE, { source: null, kind: 'chef_boom' });
  },
});

function serve(ctx, ball) {
  const rs = ball.roleState;
  const isFeast = rs.pot.every((food) => food === rs.pot[0]);
  Object.assign(rs, { pot: [], cookAt: null, flameHits: {} });
  ctx.cast(ball);
  if (isFeast) {
    rs.wavesLeft = FEAST_WAVES;
    signal(ctx, ball, 'feast');
    return;
  }
  const dish = ctx.pickRandom(Object.keys(SURPRISES));
  signal(ctx, ball, dish);
  SURPRISES[dish](ctx, ball);
}

function collectFood(ctx, ball) {
  const rs = ball.roleState;
  rs.foods = rs.foods.filter((food) => {
    if (rs.pot.length >= RECIPE_SIZE || !isTouching(food, FOOD_RADIUS, ball, ctx.tick)) return true;
    rs.pot.push(food.kind);
    signal(ctx, ball, 'pick', food);
    return false;
  });
  if (rs.pot.length === RECIPE_SIZE) rs.cookAt = ctx.tick + COOK_TICKS;
}

function flyFlames(ctx, ball) {
  const rs = ball.roleState;
  const enemies = enemiesOf(ball, ctx.state);
  const flying = [];
  for (const flame of rs.flames) {
    flame.x += flame.vx * DT;
    flame.y += flame.vy * DT;
    flame.lifeTicks -= 1;
    if (flame.lifeTicks <= 0) continue;
    bounceInArena(flame, FLAME_RADIUS, ctx.state);
    const target = enemies.find((enemy) => (rs.flameHits[enemy.id] ?? 0) < FLAME_HITS
      && isTouching(flame, FLAME_RADIUS, enemy, ctx.tick));
    if (!target) {
      flying.push(flame);
      continue;
    }
    rs.flameHits[target.id] = (rs.flameHits[target.id] ?? 0) + 1;
    ctx.hit(ball, target, FLAME_DAMAGE, { kind: 'chef_flame', reportHit: true });
    if (!ball.alive) return;
  }
  rs.flames = flying;
}

/** 食材不刷在球脚下，免得凭空捡到。 */
function dropFood(ctx, rs) {
  const spot = randomSpot(ctx, FOOD_MARGIN);
  if (!spot || ctx.state.balls.some((ball) => ball.alive && dist(ball, spot) < 2 * BALL_RADIUS)) return;
  rs.foods.push({ ...spot, kind: ctx.pickRandom(FOODS), born: ctx.tick });
}

export const chefPlugin = {
  roleKey: 'chef',
  tickOrder: 65,
  initRoleState: () => ({
    age: 0, foods: [], pot: [], cookAt: null, flames: [], flameHits: {}, wavesLeft: 0,
  }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    if (ctx.ready(ball, FOOD_PERIOD) && rs.foods.length < scaledCount(ctx.state, FOOD_LIMIT)) dropFood(ctx, rs);
    if (rs.cookAt === null) collectFood(ctx, ball);
    else if (ctx.tick >= rs.cookAt) serve(ctx, ball);
    if (!ball.alive) return;
    if (rs.wavesLeft > 0 && ctx.tick % FEAST_GAP_TICKS === 0) {
      rs.wavesLeft -= 1;
      spitFlames(ctx, ball, FEAST_FLAMES);
    }
    flyFlames(ctx, ball);
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    Object.assign(ball.roleState, { foods: [], pot: [], cookAt: null, flames: [], wavesLeft: 0 });
  },
  getTelemetry(ball) {
    const { pot, cookAt } = ball.roleState;
    return { kind: 'chef', ingredients: pot.length, cooking: cookAt !== null };
  },
};
