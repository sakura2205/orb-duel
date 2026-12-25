import { BALL_RADIUS, DT } from '../../config/constants.js';
import { keepInside } from '../rules/arena.js';
import { dist, nearestEnemies } from '../rules/targeting.js';

const PERIOD = 360;
const MAX_PINS = 4;
const NEEDLE_SPEED = 1140;
const NEEDLE_DAMAGE = 5;
const THREAD_DAMAGE = 2;
const THREAD_COOLDOWN = 90;
const FLASH_TICKS = 26;

function signal(ctx, ball, action, at = ball) {
  ctx.emit('stitch_needle', { ballId: ball.id, action, x: at.x, y: at.y });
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

/** 计算相邻两针之间随缝魂师移动牵引而变角的丝线折点。 */
export function threadVertex(ball, a, b, width, height) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  return {
    x: clamp(mx + (ball.x - mx) * 0.45, 10, width - 10),
    y: clamp(my + (ball.y - my) * 0.45, 10, height - 10),
  };
}

function shootNeedle(ctx, ball, target) {
  const rs = ball.roleState;
  const baseAngle = target
    ? Math.atan2(target.y - ball.y, target.x - ball.x)
    : Math.atan2(ball.vy || 0, ball.vx || 1);
  const angle = baseAngle + (ctx.rng.next() - 0.5) * 0.16;
  rs.needles.push({
    x: ball.x,
    y: ball.y,
    vx: Math.cos(angle) * NEEDLE_SPEED,
    vy: Math.sin(angle) * NEEDLE_SPEED,
    angle,
    hitIds: {},
  });
  ctx.cast(ball);
  signal(ctx, ball, 'shoot', ball);
}

export const stitchPlugin = {
  roleKey: 'stitch',
  tickOrder: 42,
  initRoleState: () => ({
    age: 0,
    nextPinId: 1,
    needles: [],
    pins: [],
    cutHits: {},
    flashes: [],
  }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;
    const { width, height } = state;

    while (rs.flashes.length && tick - rs.flashes[0].tick >= FLASH_TICKS) {
      rs.flashes.shift();
    }

    const enemies = nearestEnemies(ball, state);
    if (ctx.ready(ball, PERIOD) && enemies.length) {
      shootNeedle(ctx, ball, enemies[0]);
    }

    // 推进飞行中的缝魂针：命中敌人造成 5 点伤害，触墙后钉入墙面。
    for (let i = rs.needles.length - 1; i >= 0; i--) {
      if (!ball.alive) return;
      const needle = rs.needles[i];
      needle.x += needle.vx * DT;
      needle.y += needle.vy * DT;

      for (const enemy of enemies) {
        if (!enemy.alive || enemy.phaseUntil > tick || needle.hitIds[enemy.id]) continue;
        if (dist(needle, enemy) <= BALL_RADIUS + 8) {
          needle.hitIds[enemy.id] = true;
          ctx.hit(ball, enemy, NEEDLE_DAMAGE, { kind: 'stitch_needle', reportHit: true });
          if (!ball.alive) return;
        }
      }

      const hitLeft = needle.x <= 4;
      const hitRight = needle.x >= width - 4;
      const hitTop = needle.y <= 4;
      const hitBottom = needle.y >= height - 4;
      const slope = keepInside(state.edges, needle, 4);
      if (hitLeft || hitRight || hitTop || hitBottom || slope) {
        const px = clamp(needle.x, 4, width - 4);
        const py = clamp(needle.y, 4, height - 4);
        const wall = slope ? 'slope' : hitLeft ? 'left' : hitRight ? 'right' : hitTop ? 'top' : 'bottom';
        rs.pins.push({
          id: rs.nextPinId++,
          x: px,
          y: py,
          wall,
          ...(slope && { angle: Math.atan2(-slope.normalY, -slope.normalX) }),
          born: tick,
        });
        if (rs.pins.length > MAX_PINS) rs.pins.shift();
        rs.needles.splice(i, 1);
        signal(ctx, ball, 'pin', { x: px, y: py });
      }
    }

    // 相邻两枚缝魂针之间生成暗紫色丝线，丝线角度随缝魂师移动实时偏转。
    if (rs.pins.length >= 2) {
      for (let i = 0; i < rs.pins.length - 1; i++) {
        if (!ball.alive) return;
        const a = rs.pins[i];
        const b = rs.pins[i + 1];
        const mid = threadVertex(ball, a, b, width, height);
        for (const enemy of enemies) {
          if (!enemy.alive || enemy.phaseUntil > tick) continue;
          const key = `${a.id}_${b.id}_${enemy.id}`;
          if ((rs.cutHits[key] ?? 0) > tick) continue;
          const d1 = pointToSegmentDist(enemy.x, enemy.y, a.x, a.y, mid.x, mid.y);
          const d2 = pointToSegmentDist(enemy.x, enemy.y, mid.x, mid.y, b.x, b.y);
          if (Math.min(d1, d2) <= BALL_RADIUS + 4) {
            rs.cutHits[key] = tick + THREAD_COOLDOWN;
            rs.flashes.push({ x: enemy.x, y: enemy.y, tick });
            signal(ctx, ball, 'cut', enemy);
            ctx.hit(ball, enemy, THREAD_DAMAGE, { kind: 'stitch_thread', reportHit: true });
            if (!ball.alive) return;
          }
        }
      }
    }
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.needles = [];
    ball.roleState.pins = [];
    ball.roleState.flashes = [];
  },
  getTelemetry(ball) {
    const rs = ball.roleState;
    return {
      kind: 'stitch',
      pins: rs.pins.length,
      threads: Math.max(0, rs.pins.length - 1),
      castTicksRemaining: Math.max(0, PERIOD - rs.age),
    };
  },
};
