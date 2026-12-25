// 涂鸦师：朝随机方向泼颜料。自己踩上去加速，敌人踩上去减速并带出脚印；涂满一定面积就全场风干。
import { BALL_RADIUS, DT } from '../../config/constants.js';
import { bounceInArena, isInside } from '../rules/arena.js';
import { dist, enemiesOf, isTouching } from '../rules/targeting.js';

const PERIOD = 240;
const GLOBS_MIN = 2;
const GLOBS_SPREAD = 3;         // 每次 2～4 团
const GLOB_RADIUS = 10;
const GLOB_SPEED_MIN = 260;
const GLOB_SPEED_SPREAD = 460;
const GLOB_TICKS = 66;

const SPLAT_RADIUS_MIN = 46;
const SPLAT_RADIUS_SPREAD = 38;
const SPLAT_DAMAGE = 9;
const COLORS = 5;
const SHAPES = 1000;            // 色块形状编号，只影响画面

const OWNER_PACE = 1.3;
const SLOW_TICKS = 6;
const WET_TICKS = 150;
const STEP_TICKS = 16;
const FOOTPRINT_RADIUS = 17;
const FOOTPRINT_LIMIT = 40;

const CELL = 40;
const DRY_SHARE = 0.33;
const DRY_WARN_TICKS = 72;
const DRY_DAMAGE = 22;
const FLAKE_TICKS = 60;

function signal(ctx, ball, action, at) {
  ctx.emit('paint_splat', { ballId: ball.id, action, x: at.x, y: at.y });
}

const isPainted = (rs, { x, y }) => rs.splats.some((splat) => dist(splat, { x, y }) <= splat.r);

/** 统计面积用的网格：每格记 0 未涂、1 已涂，场外的格子为 null。 */
function createGrid({ width, height, edges }) {
  const cols = Math.ceil(width / CELL);
  const rows = Math.ceil(height / CELL);
  const cells = Array.from({ length: cols * rows }, (_, index) => {
    const x = ((index % cols) + 0.5) * CELL;
    const y = (Math.floor(index / cols) + 0.5) * CELL;
    return x < width && y < height && isInside(edges, x, y) ? 0 : null;
  });
  return { cols, cells, open: cells.filter((cell) => cell !== null).length, painted: 0 };
}

function addSplat(ctx, rs, { x, y, r, color }) {
  rs.splats.push({ x, y, r, color, shape: ctx.randomInt(SHAPES), born: ctx.tick });
  const { grid } = rs;
  grid.cells.forEach((cell, index) => {
    if (cell !== 0) return;
    const center = { x: ((index % grid.cols) + 0.5) * CELL, y: (Math.floor(index / grid.cols) + 0.5) * CELL };
    if (dist(center, { x, y }) > r) return;
    grid.cells[index] = 1;
    grid.painted += 1;
  });
}

function throwGlobs(ctx, ball) {
  const count = GLOBS_MIN + ctx.randomInt(GLOBS_SPREAD);
  for (let i = 0; i < count; i++) {
    const angle = ctx.rng.next() * Math.PI * 2;
    const speed = GLOB_SPEED_MIN + ctx.rng.next() * GLOB_SPEED_SPREAD;
    ball.roleState.globs.push({
      x: ball.x,
      y: ball.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      lifeTicks: GLOB_TICKS,
      color: ctx.randomInt(COLORS),
    });
  }
  ctx.cast(ball);
  signal(ctx, ball, 'splash', ball);
}

function flyGlobs(ctx, ball, enemies) {
  const rs = ball.roleState;
  const flying = [];
  for (const glob of rs.globs) {
    glob.x += glob.vx * DT;
    glob.y += glob.vy * DT;
    bounceInArena(glob, GLOB_RADIUS, ctx.state);
    glob.lifeTicks -= 1;
    if (glob.lifeTicks > 0) {
      flying.push(glob);
      continue;
    }
    const r = SPLAT_RADIUS_MIN + ctx.rng.next() * SPLAT_RADIUS_SPREAD;
    addSplat(ctx, rs, { ...glob, r });
    signal(ctx, ball, 'splat', glob);
    for (const enemy of enemies) {
      if (isTouching(glob, r - BALL_RADIUS / 2, enemy, ctx.tick)) {
        ctx.hit(ball, enemy, SPLAT_DAMAGE, { kind: 'paint_splat', reportHit: true });
      }
      if (!ball.alive) return;
    }
  }
  rs.globs = flying;
}

/** 敌人踩在颜料上减速；鞋底沾湿后走到干净的地方会留下脚印。 */
function trackSteps(ctx, rs, enemies) {
  const { tick } = ctx;
  for (const enemy of enemies) {
    if (enemy.phaseUntil > tick) continue;
    if (isPainted(rs, enemy)) {
      enemy.slowUntil = Math.max(enemy.slowUntil, tick + SLOW_TICKS);
      rs.wetUntil[enemy.id] = tick + WET_TICKS;
    } else if (rs.wetUntil[enemy.id] > tick && tick % STEP_TICKS === 0 && rs.footprints < FOOTPRINT_LIMIT) {
      rs.footprints += 1;
      addSplat(ctx, rs, { x: enemy.x, y: enemy.y, r: FOOTPRINT_RADIUS, color: rs.footprints % COLORS });
    }
  }
}

function dryOut(ctx, ball, enemies) {
  const rs = ball.roleState;
  signal(ctx, ball, 'dry', ball);
  const caught = enemies.filter((enemy) => !(enemy.phaseUntil > ctx.tick) && isPainted(rs, enemy));
  Object.assign(rs, {
    flakes: rs.splats, driedAt: ctx.tick, splats: [], grid: createGrid(ctx.state), footprints: 0, wetUntil: {}, dryAt: null,
  });
  for (const enemy of caught) {
    ctx.hit(ball, enemy, DRY_DAMAGE, { kind: 'paint_dry', reportHit: true });
    if (!ball.alive) return;
  }
}

export const paintPlugin = {
  roleKey: 'paint',
  tickOrder: 64,
  initRoleState: () => ({
    age: 150, globs: [], splats: [], grid: null, footprints: 0, wetUntil: {}, dryAt: null, flakes: [], driedAt: 0,
  }),
  getSpeedMultiplier(ball) {
    return isPainted(ball.roleState, ball) ? OWNER_PACE : 1;
  },
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;
    const enemies = enemiesOf(ball, state);
    rs.grid ??= createGrid(state);
    if (rs.flakes.length && tick - rs.driedAt >= FLAKE_TICKS) rs.flakes = [];
    if (ctx.ready(ball, PERIOD)) throwGlobs(ctx, ball);
    flyGlobs(ctx, ball, enemies);
    if (!ball.alive) return;
    trackSteps(ctx, rs, enemies);
    if (rs.dryAt === null && rs.grid.painted >= rs.grid.open * DRY_SHARE) {
      rs.dryAt = tick + DRY_WARN_TICKS;
      signal(ctx, ball, 'full', ball);
    }
    if (rs.dryAt !== null && tick >= rs.dryAt) dryOut(ctx, ball, enemies);
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    Object.assign(ball.roleState, { globs: [], splats: [], flakes: [], dryAt: null });
  },
  getTelemetry(ball) {
    const { age, grid } = ball.roleState;
    const share = grid ? grid.painted / (grid.open * DRY_SHARE) : 0;
    return {
      kind: 'paint',
      fillPercent: Math.min(100, Math.round(share * 100)),
      castTicksRemaining: Math.max(0, PERIOD - age),
    };
  },
};
