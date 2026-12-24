import { BALL_RADIUS, BASE_SPEED } from '../../config/constants.js';
import { dist, nearestEnemies } from '../rules/targeting.js';

const PERIOD = 600;
const STANCE_TICKS = 300;
const SPIN_TICKS = 96;
const ORBIT_RADIUS = BALL_RADIUS * 2 + 4;
const THROW_TICKS = 72;
const THROW_SPEED = BASE_SPEED * 2.5;
const THROW_DAMAGE = 6;
const SLAM_DAMAGE = 12;
const CRASH_DAMAGE = 10;
const IMPACT_FLASH_TICKS = 36;

function signal(ctx, ball, action, at = ball) {
  ctx.emit('gladiator_throw', { ballId: ball.id, action, x: at.x, y: at.y });
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeSpeed(ball, speed) {
  const cur = Math.hypot(ball.vx, ball.vy);
  if (cur < 1) {
    ball.vx = speed;
    ball.vy = 0;
  } else {
    ball.vx = (ball.vx / cur) * speed;
    ball.vy = (ball.vy / cur) * speed;
  }
}

export const gladiatorPlugin = {
  roleKey: 'gladiator',
  tickOrder: 33,
  initRoleState: () => ({
    age: 0,
    stanceUntil: -1,
    grab: null,
    thrown: null,
    impact: null,
  }),
  getSpeedMultiplier(ball, _other, ctx) {
    const rs = ball.roleState;
    if (rs.grab) return 0.25;
    if (rs.stanceUntil > ctx.tick) return 1.22;
    return 1;
  },
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;
    const { width, height } = state;

    if (rs.impact && tick - rs.impact.tick >= IMPACT_FLASH_TICKS) {
      rs.impact = null;
    }

    if (!rs.grab && rs.stanceUntil <= tick && ctx.ready(ball, PERIOD)) {
      rs.stanceUntil = tick + STANCE_TICKS;
      const target = nearestEnemies(ball, state)[0];
      if (target) {
        const angle = Math.atan2(target.y - ball.y, target.x - ball.x) + (ctx.rng.next() - 0.5) * 0.24;
        const speed = Math.max(Math.hypot(ball.vx, ball.vy), BASE_SPEED);
        ball.vx = Math.cos(angle) * speed;
        ball.vy = Math.sin(angle) * speed;
      }
      ctx.cast(ball);
      signal(ctx, ball, 'stance', ball);
    }

    // 抓取旋转阶段：目标绕角斗士高速旋转两圈（4π），满圈沿切线甩出。
    if (rs.grab) {
      const victim = ctx.ballById(rs.grab.targetId);
      if (!victim?.alive || victim.phaseUntil > tick || victim.frozenTicks > 0) {
        if (victim?.alive && victim.stasisUntil >= tick) victim.stasisUntil = -1;
        rs.grab = null;
      } else {
        rs.grab.angle += rs.grab.spinDir * ((Math.PI * 4) / SPIN_TICKS);
        victim.stasisUntil = Math.max(victim.stasisUntil, tick + 2);
        ball.lockUntil[victim.id] = tick + 6;
        victim.lockUntil[ball.id] = tick + 6;
        victim.x = clamp(ball.x + Math.cos(rs.grab.angle) * ORBIT_RADIUS, BALL_RADIUS, width - BALL_RADIUS);
        victim.y = clamp(ball.y + Math.sin(rs.grab.angle) * ORBIT_RADIUS, BALL_RADIUS, height - BALL_RADIUS);
        victim.vx = 0;
        victim.vy = 0;

        if (tick >= rs.grab.endTick) {
          const tangent = rs.grab.angle + rs.grab.spinDir * (Math.PI / 2);
          victim.stasisUntil = -1;
          victim.vx = Math.cos(tangent) * THROW_SPEED;
          victim.vy = Math.sin(tangent) * THROW_SPEED;
          victim.trail = [];
          ball.lockUntil[victim.id] = tick + 44;
          victim.lockUntil[ball.id] = tick + 44;
          rs.grab = null;
          rs.thrown = { targetId: victim.id, untilTick: tick + THROW_TICKS };
          signal(ctx, ball, 'throw', victim);
          ctx.hit(ball, victim, THROW_DAMAGE, { kind: 'gladiator_throw', reportHit: true });
          if (!ball.alive) return;
        }
      }
    }

    // 甩出飞行阶段：撞墙追加 12 点伤害；砸中其他小球双方同时受 10 点伤害。
    if (rs.thrown) {
      const victim = ctx.ballById(rs.thrown.targetId);
      if (
        !victim?.alive
        || tick > rs.thrown.untilTick
        || victim.frozenTicks > 0
        || victim.grappledById != null
      ) {
        if (victim?.alive && Math.hypot(victim.vx, victim.vy) > BASE_SPEED * 1.4) {
          normalizeSpeed(victim, BASE_SPEED);
        }
        rs.thrown = null;
      } else {
        const hitWall =
          victim.x <= BALL_RADIUS + 2
          || victim.x >= width - BALL_RADIUS - 2
          || victim.y <= BALL_RADIUS + 2
          || victim.y >= height - BALL_RADIUS - 2;

        if (hitWall) {
          rs.thrown = null;
          normalizeSpeed(victim, BASE_SPEED);
          rs.impact = { x: victim.x, y: victim.y, tick, kind: 'slam' };
          signal(ctx, ball, 'slam', victim);
          ctx.hit(ball, victim, SLAM_DAMAGE, { kind: 'gladiator_slam', reportHit: true });
          if (!ball.alive) return;
        } else {
          for (const other of state.balls) {
            if (
              !other.alive
              || other.id === ball.id
              || other.id === victim.id
              || other.phaseUntil > tick
            ) {
              continue;
            }
            if (dist(victim, other) <= BALL_RADIUS * 2 + 4) {
              rs.thrown = null;
              const mid = { x: (victim.x + other.x) / 2, y: (victim.y + other.y) / 2 };
              rs.impact = { x: mid.x, y: mid.y, tick, kind: 'crash' };
              signal(ctx, ball, 'crash', mid);
              ctx.hit(ball, victim, CRASH_DAMAGE, { kind: 'gladiator_crash', reportHit: true });
              if (ball.alive && other.alive) {
                ctx.hit(ball, other, CRASH_DAMAGE, { kind: 'gladiator_crash', reportHit: true });
              }
              if (victim.alive && other.alive) {
                ctx.separateBalls(victim, other);
              } else if (victim.alive) {
                normalizeSpeed(victim, BASE_SPEED);
              }
              break;
            }
          }
        }
      }
    }
  },
  onWallBounce() { return 0; },
  onBallCollision(ball, other, ctx) {
    const rs = ball.roleState;
    const tick = ctx.tick;
    if (
      rs.stanceUntil <= tick
      || rs.grab
      || !other.alive
      || other.factionId === ball.factionId
      || other.phaseUntil > tick
      || other.frozenTicks > 0
      || other.grappledById != null
      || other.grappleTargetId != null
    ) {
      return;
    }
    const startAngle = Math.atan2(other.y - ball.y, other.x - ball.x);
    const spinDir = ctx.rng.next() < 0.5 ? 1 : -1;
    rs.stanceUntil = -1;
    rs.grab = {
      targetId: other.id,
      angle: startAngle,
      spinDir,
      startTick: tick,
      endTick: tick + SPIN_TICKS,
    };
    other.stasisUntil = Math.max(other.stasisUntil, tick + 2);
    ball.lockUntil[other.id] = tick + 6;
    other.lockUntil[ball.id] = tick + 6;
    signal(ctx, ball, 'grab', other);
  },
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball, ctx) {
    const rs = ball.roleState;
    if (rs.grab) {
      const victim = ctx.ballById(rs.grab.targetId);
      if (victim?.alive) {
        victim.stasisUntil = -1;
        normalizeSpeed(victim, BASE_SPEED);
      }
      rs.grab = null;
    }
    if (rs.thrown) {
      const victim = ctx.ballById(rs.thrown.targetId);
      if (victim?.alive && Math.hypot(victim.vx, victim.vy) > BASE_SPEED * 1.4) {
        normalizeSpeed(victim, BASE_SPEED);
      }
      rs.thrown = null;
    }
    rs.stanceUntil = -1;
  },
  getTelemetry(ball, ctx) {
    const rs = ball.roleState;
    return {
      kind: 'gladiator',
      stanceTicks: Math.max(0, rs.stanceUntil - ctx.tick),
      spinning: Boolean(rs.grab),
      castTicksRemaining: Math.max(0, PERIOD - rs.age),
    };
  },
};
