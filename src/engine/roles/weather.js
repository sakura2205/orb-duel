// 天气师：每隔几秒随机换一次全场天气，换得越多天气越极端。单次伤害都很低。
import { BASE_SPEED, DT } from '../../config/constants.js';
import { randomSpot } from '../rules/placement.js';
import { enemiesOf, isTouching } from '../rules/targeting.js';

const PERIOD = 600;
const FIRST_DELAY = 180;
/** 天气的密度、风力和回血最多强到这一级；伤害则一直上涨，对局不会没完没了。 */
const STRENGTH_MAX = 5;
const LEVELS_PER_DAMAGE = 4;
const WEATHERS = ['rain', 'gale', 'storm', 'rainbow', 'tailwind'];

// 暴雨：全场敌人减速，隔一阵落下一片冰雹。
const SLOW_TICKS = 6;
// 大风：把敌人的去向慢慢吹偏，吹来的落叶打人。
const GALE_FORCE = 260;
const GALE_FORCE_PER_LEVEL = 60;
const LEAF_SPEED = 520;
const LEAF_RADIUS = 12;
const LEAF_DAMAGE = 3;
// 雷雨：随机位置先亮预警再落雷。
const BOLT_WARN_TICKS = 54;
const BOLT_RADIUS = 52;
const BOLT_DAMAGE = 6;
const BOLT_MARGIN = 24;
// 冰雹与落雷共用落点流程，只是更小、更密。
const HAIL_RADIUS = 24;
const HAIL_DAMAGE = 3;
// 彩虹：按固定间隔回血。
const HEAL_PERIOD = 60;
const HEAL_BASE = 1;
// 顺风：自己加速，撞人更疼。
const TAILWIND_PACE = 1.8;
const TAILWIND_PACE_PER_LEVEL = 0.12;
const RAM_DAMAGE = 8;

/** 每种天气投放一次的间隔，等级越高越密。 */
const SPAWN_PERIOD = { rain: 30, gale: 40, storm: 34 };
const strengthOf = ({ level }) => Math.min(STRENGTH_MAX, level);
const damageOf = ({ level }, base) => base + Math.floor(level / LEVELS_PER_DAMAGE);
const spawnPeriod = (rs) => Math.max(10, SPAWN_PERIOD[rs.weather] - strengthOf(rs) * 4);

function signal(ctx, ball, action, at) {
  ctx.emit('weather_shift', { ballId: ball.id, action, x: at.x, y: at.y });
}

/** 换成另一种随机天气；风向也重新随机。 */
function changeWeather(ctx, ball) {
  const rs = ball.roleState;
  rs.weather = ctx.pickRandom(WEATHERS.filter((weather) => weather !== rs.weather));
  rs.level += 1;
  rs.since = ctx.tick;
  rs.wind = ctx.rng.next() * Math.PI * 2;
  ctx.cast(ball);
  signal(ctx, ball, rs.weather, ball);
}

function dropFromSky(ctx, rs, kind) {
  const spot = randomSpot(ctx, BOLT_MARGIN, 0);
  if (spot) rs.drops.push({ ...spot, kind, born: ctx.tick });
}

/** 落叶从上风口的随机位置飘进场，横穿全场。 */
function blowLeaf(ctx, rs) {
  const { width, height } = ctx.state;
  const reach = Math.hypot(width, height) / 2;
  const [cos, sin] = [Math.cos(rs.wind), Math.sin(rs.wind)];
  const side = (ctx.rng.next() - 0.5) * 2 * reach;
  rs.leaves.push({
    x: width / 2 - cos * reach - sin * side,
    y: height / 2 - sin * reach + cos * side,
    vx: cos * LEAF_SPEED,
    vy: sin * LEAF_SPEED,
    lifeTicks: Math.ceil((2 * reach) / (LEAF_SPEED * DT)),
  });
}

/** 风只改变敌人的去向，不改变快慢；被击退、冻结、咬住或虚化的敌人不受影响。 */
function bendCourse(ctx, rs, enemy) {
  if (enemy.push || enemy.frozenTicks > 0 || enemy.grappledById != null || enemy.phaseUntil > ctx.tick) return;
  const force = (GALE_FORCE + strengthOf(rs) * GALE_FORCE_PER_LEVEL) * DT;
  const vx = enemy.vx + Math.cos(rs.wind) * force;
  const vy = enemy.vy + Math.sin(rs.wind) * force;
  const speed = Math.hypot(vx, vy);
  if (speed < 1) return;
  enemy.vx = (vx / speed) * BASE_SPEED;
  enemy.vy = (vy / speed) * BASE_SPEED;
}

function runWeather(ctx, ball, enemies) {
  const rs = ball.roleState;
  const elapsed = ctx.tick - rs.since;
  if (SPAWN_PERIOD[rs.weather] && elapsed % spawnPeriod(rs) === 0) {
    if (rs.weather === 'gale') blowLeaf(ctx, rs);
    else dropFromSky(ctx, rs, rs.weather === 'storm' ? 'bolt' : 'hail');
  }
  if (rs.weather === 'rain') {
    for (const enemy of enemies) enemy.slowUntil = Math.max(enemy.slowUntil, ctx.tick + SLOW_TICKS);
  } else if (rs.weather === 'gale') {
    for (const enemy of enemies) bendCourse(ctx, rs, enemy);
  } else if (rs.weather === 'rainbow' && elapsed % HEAL_PERIOD === HEAL_PERIOD - 1) {
    ctx.heal(ball, HEAL_BASE + Math.floor(strengthOf(rs) / 2), 'weather_rainbow');
  }
}

function landDrops(ctx, ball, enemies) {
  const rs = ball.roleState;
  const landed = rs.drops.filter((drop) => ctx.tick - drop.born >= BOLT_WARN_TICKS);
  if (!landed.length) return;
  rs.drops = rs.drops.filter((drop) => !landed.includes(drop));
  for (const drop of landed) {
    const isBolt = drop.kind === 'bolt';
    if (isBolt) {
      rs.flash = { x: drop.x, y: drop.y, born: ctx.tick };
      signal(ctx, ball, 'bolt', drop);
    }
    for (const enemy of enemies) {
      if (!isTouching(drop, isBolt ? BOLT_RADIUS : HAIL_RADIUS, enemy, ctx.tick)) continue;
      ctx.hit(ball, enemy, damageOf(rs, isBolt ? BOLT_DAMAGE : HAIL_DAMAGE), { kind: `weather_${drop.kind}`, reportHit: true });
      if (!ball.alive) return;
    }
  }
}

function flyLeaves(ctx, ball, enemies) {
  const rs = ball.roleState;
  const flying = [];
  for (const leaf of rs.leaves) {
    leaf.x += leaf.vx * DT;
    leaf.y += leaf.vy * DT;
    leaf.lifeTicks -= 1;
    const struck = enemies.find((enemy) => isTouching(leaf, LEAF_RADIUS, enemy, ctx.tick));
    if (struck) ctx.hit(ball, struck, damageOf(rs, LEAF_DAMAGE), { kind: 'weather_leaf', reportHit: true });
    else if (leaf.lifeTicks > 0) flying.push(leaf);
    if (!ball.alive) return;
  }
  rs.leaves = flying;
}

export const weatherPlugin = {
  roleKey: 'weather',
  tickOrder: 68,
  initRoleState: () => ({
    age: PERIOD - FIRST_DELAY, weather: 'calm', level: 0, since: 0, wind: 0, drops: [], leaves: [], flash: null,
  }),
  getSpeedMultiplier(ball) {
    const rs = ball.roleState;
    return rs.weather === 'tailwind' ? TAILWIND_PACE + strengthOf(rs) * TAILWIND_PACE_PER_LEVEL : 1;
  },
  onTick(ball, ctx) {
    const enemies = enemiesOf(ball, ctx.state);
    if (ctx.ready(ball, PERIOD)) changeWeather(ctx, ball);
    runWeather(ctx, ball, enemies);
    landDrops(ctx, ball, enemies);
    if (ball.alive) flyLeaves(ctx, ball, enemies);
  },
  onWallBounce() { return 0; },
  onBallCollision(ball, other, ctx) {
    const rs = ball.roleState;
    if (rs.weather === 'tailwind') ctx.hit(ball, other, damageOf(rs, RAM_DAMAGE), { kind: 'weather_ram', reportHit: true });
  },
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    Object.assign(ball.roleState, { weather: 'calm', drops: [], leaves: [], flash: null });
  },
  getTelemetry(ball) {
    const { age, weather, level } = ball.roleState;
    return { kind: 'weather', weather, level, castTicksRemaining: Math.max(0, PERIOD - age) };
  },
};
