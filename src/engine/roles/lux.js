import { BALL_RADIUS } from '../../config/constants.js';
import { keepInside, reflect } from '../rules/arena.js';
import { nearestEnemies } from '../rules/targeting.js';

const PERIOD = 540;
const WARN_TICKS = 54;          // 0.45s 预警
const BLAST_TICKS = 48;         // 0.40s 爆亮持续
const MAX_BOUNCES = 4;          // 真实镜面反射 4 次（共 5 段折线）
const SEGMENT_DAMAGES = [7, 10, 13, 16, 16];
const BEAM_HIT_RADIUS = BALL_RADIUS + 8;

function signal(ctx, ball, action, at = ball) {
  ctx.emit('lux_laser', { ballId: ball.id, action, x: at.x, y: at.y });
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function pointToSegmentDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

/** 射线在 limit 之前最先碰到的场地斜边：距离与朝内法线；没有则返回 null。 */
function nearestSlope(edges, pad, x, y, dx, dy, limit) {
  let nearest = null;
  for (const { nx, ny, d } of edges) {
    const approach = nx * dx + ny * dy;
    if (approach <= 1e-9) continue;
    const t = (d - pad - nx * x - ny * y) / approach;
    if (t < (nearest?.t ?? limit)) nearest = { t, normalX: -nx, normalY: -ny };
  }
  return nearest;
}

/** 从起点按给定角度追踪碰墙镜面反射 maxBounces 次的完整几何折线。 */
export function traceReflectedRay(startX, startY, angle, width, height, maxBounces = MAX_BOUNCES, edges = []) {
  const pad = 6;
  const start = { x: clamp(startX, pad, width - pad), y: clamp(startY, pad, height - pad) };
  keepInside(edges, start, pad);
  let { x, y } = start;
  let dx = Math.cos(angle);
  let dy = Math.sin(angle);
  if (Math.abs(dx) < 0.08) dx = dx < 0 ? -0.08 : 0.08;
  if (Math.abs(dy) < 0.08) dy = dy < 0 ? -0.08 : 0.08;
  const norm = Math.hypot(dx, dy);
  dx /= norm;
  dy /= norm;

  const segments = [];
  for (let b = 0; b <= maxBounces; b++) {
    const tX = dx > 0 ? (width - pad - x) / dx : (pad - x) / dx;
    const tY = dy > 0 ? (height - pad - y) / dy : (pad - y) / dy;
    const slope = nearestSlope(edges, pad, x, y, dx, dy, Math.min(tX, tY));
    const t = Math.max(1e-3, slope ? slope.t : Math.min(tX, tY));
    const nx = clamp(x + dx * t, pad, width - pad);
    const ny = clamp(y + dy * t, pad, height - pad);
    segments.push({
      x1: Math.round(x * 10) / 10,
      y1: Math.round(y * 10) / 10,
      x2: Math.round(nx * 10) / 10,
      y2: Math.round(ny * 10) / 10,
      bounce: b,
    });
    if (slope) {
      const ray = { vx: dx, vy: dy };
      reflect(ray, slope);
      dx = ray.vx;
      dy = ray.vy;
    } else {
      if (tX <= tY + 1e-4) dx = -dx;
      if (tY <= tX + 1e-4) dy = -dy;
    }
    x = nx;
    y = ny;
  }
  return segments;
}

export const luxPlugin = {
  roleKey: 'lux',
  tickOrder: 58,
  initRoleState: () => ({
    age: 360,
    ray: null,
    blast: null,
  }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;
    const { width, height } = state;

    if (rs.blast && tick >= rs.blast.untilTick) {
      rs.blast = null;
    }

    const enemies = nearestEnemies(ball, state);

    // 每隔 4.5 秒朝随机方向射出一道金色圣光射线，预警 0.45 秒。
    if (!rs.ray && ctx.ready(ball, PERIOD) && enemies.length) {
      const angle = ctx.rng.next() * Math.PI * 2;
      const segments = traceReflectedRay(ball.x, ball.y, angle, width, height, MAX_BOUNCES, state.edges);
      rs.ray = {
        segments,
        born: tick,
        fireTick: tick + WARN_TICKS,
      };
      ctx.cast(ball);
      signal(ctx, ball, 'warn', ball);
    }

    // 预警结束：整条几何折光同时爆亮，路径上敌人按最高反射段伤害结算（7 → 10 → 13 → 16）。
    if (rs.ray && tick >= rs.ray.fireTick) {
      const segments = rs.ray.segments;
      rs.blast = {
        segments,
        born: tick,
        untilTick: tick + BLAST_TICKS,
      };
      rs.ray = null;
      signal(ctx, ball, 'fire', ball);

      for (const enemy of enemies) {
        if (!ball.alive) return;
        if (!enemy.alive || enemy.phaseUntil > tick) continue;
        let bestBounce = -1;
        for (const seg of segments) {
          const d = pointToSegmentDist(enemy.x, enemy.y, seg.x1, seg.y1, seg.x2, seg.y2);
          if (d <= BEAM_HIT_RADIUS && seg.bounce > bestBounce) {
            bestBounce = seg.bounce;
          }
        }
        if (bestBounce >= 0) {
          const dmg = SEGMENT_DAMAGES[Math.min(bestBounce, SEGMENT_DAMAGES.length - 1)];
          ctx.hit(ball, enemy, dmg, { kind: 'lux_laser', reportHit: true });
          if (!ball.alive) return;
        }
      }
    }
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.ray = null;
    ball.roleState.blast = null;
  },
  getTelemetry(ball, ctx) {
    const rs = ball.roleState;
    const warningTicks = rs.ray ? Math.max(0, rs.ray.fireTick - ctx.tick) : 0;
    return {
      kind: 'lux',
      warningTicks,
      bounces: MAX_BOUNCES,
      castTicksRemaining: rs.ray ? warningTicks : Math.max(0, PERIOD - rs.age),
    };
  },
};
