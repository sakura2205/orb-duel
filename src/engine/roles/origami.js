import { BALL_RADIUS } from '../../config/constants.js';
import { keepInside } from '../rules/arena.js';
import { dist, nearestEnemies } from '../rules/targeting.js';

const PERIOD = 840;
const WARN_TICKS = 120;
const MAX_FOLDS = 3;
const UNFOLD_DELAY = 54;
const CRUSH_DIST = 110;
const CRUSH_DAMAGE = 14;
const SOLO_CRUSH_DAMAGE = 8;
const TEAR_RADIUS = 78;
const TEAR_DAMAGE = 12;
const FLASH_TICKS = 48;

function signal(ctx, ball, action, at = ball) {
  ctx.emit('origami_fold', { ballId: ball.id, action, x: at.x, y: at.y });
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function pointToSegmentDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/** 计算穿过 (cx, cy)、方向 (dx, dy) 的直线与场地矩形的交点线段。 */
function clipLineToArena(cx, cy, dx, dy, width, height) {
  const hits = [];
  if (Math.abs(dx) > 1e-6) {
    for (const x of [0, width]) {
      const t = (x - cx) / dx;
      const y = cy + dy * t;
      if (y >= -1e-4 && y <= height + 1e-4) hits.push({ x, y: clamp(y, 0, height), t });
    }
  }
  if (Math.abs(dy) > 1e-6) {
    for (const y of [0, height]) {
      const t = (y - cy) / dy;
      const x = cx + dx * t;
      if (x >= -1e-4 && x <= width + 1e-4) hits.push({ x: clamp(x, 0, width), y, t });
    }
  }
  hits.sort((a, b) => a.t - b.t);
  const first = hits[0] ?? { x: 0, y: cy };
  const last = hits[hits.length - 1] ?? { x: width, y: cy };
  return { x1: first.x, y1: first.y, x2: last.x, y2: last.y };
}

function createCrease(ctx, ball, enemies) {
  const { width, height } = ctx.state;
  const angles = [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4];
  const angle = angles[ctx.randomInt(angles.length)];
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const nx = -dy;
  const ny = dx;
  const cx = width * (0.35 + 0.3 * ctx.rng.next());
  const cy = height * (0.35 + 0.3 * ctx.rng.next());
  const seg = clipLineToArena(cx, cy, dx, dy, width, height);

  let posCount = 0;
  let negCount = 0;
  for (const enemy of enemies) {
    const signed = (enemy.x - cx) * nx + (enemy.y - cy) * ny;
    if (signed >= 0) posCount += 1;
    else negCount += 1;
  }
  const side = posCount >= negCount ? 1 : -1;
  return {
    ...seg,
    cx,
    cy,
    nx,
    ny,
    side,
    born: ctx.tick,
    warnUntil: ctx.tick + WARN_TICKS,
  };
}

function mirrorPoint(x, y, crease) {
  const signed = (x - crease.cx) * crease.nx + (y - crease.cy) * crease.ny;
  return {
    x: x - 2 * signed * crease.nx,
    y: y - 2 * signed * crease.ny,
  };
}

function mirrorVector(vx, vy, crease) {
  const dot = vx * crease.nx + vy * crease.ny;
  return {
    vx: vx - 2 * dot * crease.nx,
    vy: vy - 2 * dot * crease.ny,
  };
}

function mirrorProjectile(proj, crease, { width, height, edges }) {
  const signed = (proj.x - crease.cx) * crease.nx + (proj.y - crease.cy) * crease.ny;
  if (signed * crease.side <= 0) return false;
  const mirrored = mirrorPoint(proj.x, proj.y, crease);
  proj.x = clamp(mirrored.x, 6, width - 6);
  proj.y = clamp(mirrored.y, 6, height - 6);
  keepInside(edges, proj, 6);
  if (typeof proj.vx === 'number' && typeof proj.vy === 'number') {
    const vel = mirrorVector(proj.vx, proj.vy, crease);
    proj.vx = vel.vx;
    proj.vy = vel.vy;
  }
  if (typeof proj.angle === 'number') {
    const vel = mirrorVector(Math.cos(proj.angle), Math.sin(proj.angle), crease);
    proj.angle = Math.atan2(vel.vy, vel.vx);
  }
  if (typeof proj.targetX === 'number' && typeof proj.targetY === 'number') {
    const targetMirrored = mirrorPoint(proj.targetX, proj.targetY, crease);
    const target = { x: clamp(targetMirrored.x, 12, width - 12), y: clamp(targetMirrored.y, 12, height - 12) };
    keepInside(edges, target, 12);
    proj.targetX = target.x;
    proj.targetY = target.y;
  }
  if (Array.isArray(proj.tail)) {
    proj.tail = [];
  }
  return true;
}

function executeFold(ctx, ball, crease, enemies) {
  const { state, tick } = ctx;
  const { width, height } = state;
  const rs = ball.roleState;
  const foldedEnemies = [];

  // 1. 镜像翻转折痕一侧的敌人
  for (const enemy of enemies) {
    if (!enemy.alive || enemy.phaseUntil > tick) continue;
    const signed = (enemy.x - crease.cx) * crease.nx + (enemy.y - crease.cy) * crease.ny;
    if (signed * crease.side <= 0) continue;
    const mirrored = mirrorPoint(enemy.x, enemy.y, crease);
    const vel = mirrorVector(enemy.vx, enemy.vy, crease);
    enemy.x = clamp(mirrored.x, BALL_RADIUS, width - BALL_RADIUS);
    enemy.y = clamp(mirrored.y, BALL_RADIUS, height - BALL_RADIUS);
    keepInside(state.edges, enemy, BALL_RADIUS);
    enemy.vx = vel.vx;
    enemy.vy = vel.vy;
    enemy.trail = [];
    ctx.emit('trail_reset', { ballId: enemy.id, reason: 'origami_fold' });
    foldedEnemies.push(enemy);
  }

  // 2. 镜像翻转折痕一侧的全部敌方飞行道具（shards、missiles、boulders 及角色自有飞弹）
  for (const list of [state.entities.shards, state.entities.missiles, state.entities.boulders]) {
    for (const proj of list) {
      const owner = proj.ownerId != null ? ctx.ballById(proj.ownerId) : null;
      if (owner && owner.factionId === ball.factionId) continue;
      if (mirrorProjectile(proj, crease, state)) {
        rs.flashes.push({ kind: 'crush', x: proj.x, y: proj.y, tick });
      }
    }
  }
  for (const enemy of enemies) {
    const ers = enemy.roleState;
    if (!ers) continue;
    if (ers.heart && mirrorProjectile(ers.heart, crease, state)) {
      rs.flashes.push({ kind: 'crush', x: ers.heart.x, y: ers.heart.y, tick });
    }
    for (const list of [ers.needles, ers.larvae, ers.rockets, ers.sparks, ers.shots, ers.globs, ers.flames]) {
      if (!Array.isArray(list)) continue;
      for (const proj of list) {
        if (mirrorProjectile(proj, crease, state)) {
          rs.flashes.push({ kind: 'crush', x: proj.x, y: proj.y, tick });
        }
      }
    }
  }

  signal(ctx, ball, 'fold', { x: crease.cx, y: crease.cy });

  // 3. 被折叠到一起的敌人受到挤压伤害
  const crushedIds = {};
  for (const folded of foldedEnemies) {
    if (!folded.alive) continue;
    for (const other of enemies) {
      if (!other.alive || other.id === folded.id) continue;
      if (dist(folded, other) <= CRUSH_DIST) {
        crushedIds[folded.id] = true;
        crushedIds[other.id] = true;
      }
    }
  }

  const crushedList = Object.keys(crushedIds);
  if (crushedList.length > 0) {
    for (const idStr of crushedList) {
      if (!ball.alive) return;
      const victim = ctx.ballById(Number(idStr));
      if (!victim?.alive) continue;
      rs.flashes.push({ kind: 'crush', x: victim.x, y: victim.y, tick });
      signal(ctx, ball, 'crush', victim);
      ctx.hit(ball, victim, CRUSH_DAMAGE, { kind: 'origami_crush', reportHit: true });
    }
  } else if (foldedEnemies.length === 1 && enemies.length === 1) {
    const solo = foldedEnemies[0];
    if (solo.alive) {
      rs.flashes.push({ kind: 'crush', x: solo.x, y: solo.y, tick });
      signal(ctx, ball, 'crush', solo);
      ctx.hit(ball, solo, SOLO_CRUSH_DAMAGE, { kind: 'origami_crush', reportHit: true });
    }
  }

  rs.folds.push({
    x1: crease.x1,
    y1: crease.y1,
    x2: crease.x2,
    y2: crease.y2,
    cx: crease.cx,
    cy: crease.cy,
    foldedAt: tick,
  });
  if (rs.folds.length >= MAX_FOLDS) {
    rs.unfoldAt = tick + UNFOLD_DELAY;
  }
}

function unfoldAndTear(ctx, ball, enemies) {
  const rs = ball.roleState;
  const tick = ctx.tick;
  const hitCounts = {};
  signal(ctx, ball, 'tear', ball);

  for (const fold of rs.folds) {
    rs.flashes.push({
      kind: 'tear',
      x1: fold.x1,
      y1: fold.y1,
      x2: fold.x2,
      y2: fold.y2,
      tick,
    });
    for (const enemy of enemies) {
      if (!ball.alive) return;
      if (!enemy.alive || enemy.phaseUntil > tick) continue;
      if ((hitCounts[enemy.id] ?? 0) >= 2) continue;
      const d = pointToSegmentDist(enemy.x, enemy.y, fold.x1, fold.y1, fold.x2, fold.y2);
      if (d <= TEAR_RADIUS) {
        hitCounts[enemy.id] = (hitCounts[enemy.id] ?? 0) + 1;
        ctx.hit(ball, enemy, TEAR_DAMAGE, { kind: 'origami_tear', reportHit: true });
      }
    }
  }

  rs.folds = [];
  rs.unfoldAt = null;
}

export const origamiPlugin = {
  roleKey: 'origami',
  tickOrder: 46,
  initRoleState: () => ({
    age: 0,
    pending: null,
    folds: [],
    unfoldAt: null,
    flashes: [],
  }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;

    while (rs.flashes.length && tick - rs.flashes[0].tick >= FLASH_TICKS) {
      rs.flashes.shift();
    }

    const enemies = nearestEnemies(ball, state);

    if (rs.unfoldAt != null && tick >= rs.unfoldAt) {
      unfoldAndTear(ctx, ball, enemies);
      return;
    }

    if (rs.pending) {
      if (tick >= rs.pending.warnUntil) {
        const crease = rs.pending;
        rs.pending = null;
        executeFold(ctx, ball, crease, enemies);
      }
      return;
    }

    if (rs.unfoldAt == null && ctx.ready(ball, PERIOD) && enemies.length) {
      rs.pending = createCrease(ctx, ball, enemies);
      ctx.cast(ball);
      signal(ctx, ball, 'crease', { x: rs.pending.cx, y: rs.pending.cy });
    }
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.pending = null;
    ball.roleState.folds = [];
    ball.roleState.unfoldAt = null;
    ball.roleState.flashes = [];
  },
  getTelemetry(ball, ctx) {
    const rs = ball.roleState;
    return {
      kind: 'origami',
      folds: rs.folds.length,
      warningTicks: rs.pending ? Math.max(0, rs.pending.warnUntil - ctx.tick) : 0,
      castTicksRemaining: Math.max(0, PERIOD - rs.age),
    };
  },
};
