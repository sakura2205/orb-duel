import { BALL_RADIUS, BASE_SPEED, DT } from '../../config/constants.js';
import { bounceInside } from '../rules/arena.js';
import { dist } from '../rules/targeting.js';

const PERIOD = 540;
const MAX_BUBBLES = 6;
const BUBBLE_SPEED = 115;
const BUBBLE_LIFE = 840;
const NORMAL_RADIUS = 24;
const GIANT_RADIUS = 42;
const TRAP_TICKS = 240;
const NORMAL_POP_RADIUS = 95;
const GIANT_POP_RADIUS = 190;
const NORMAL_POP_DAMAGE = 8;
const GIANT_POP_DAMAGE = 16;
const POP_FLASH_TICKS = 36;

function signal(ctx, ball, action, at = ball) {
  ctx.emit('bubble_pop', { ballId: ball.id, action, x: at.x, y: at.y });
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function popBubble(ctx, ball, bubble, at) {
  const rs = ball.roleState;
  const radius = bubble.giant ? GIANT_POP_RADIUS : NORMAL_POP_RADIUS;
  const damage = bubble.giant ? GIANT_POP_DAMAGE : NORMAL_POP_DAMAGE;
  rs.pops.push({ x: at.x, y: at.y, r: radius, giant: bubble.giant, tick: ctx.tick });
  ctx.emitBlast(ball, at, radius, 'bubble_pop', bubble.giant ? 5 : 3);
  signal(ctx, ball, bubble.giant ? 'giant_pop' : 'pop', at);
  for (const enemy of ctx.state.balls) {
    if (!enemy.alive || enemy.factionId === ball.factionId) continue;
    if (dist(at, enemy) <= radius + BALL_RADIUS) {
      ctx.hit(ball, enemy, damage, { kind: 'bubble_pop', reportHit: true });
      if (!ball.alive) return;
    }
  }
}

export const bubblePlugin = {
  roleKey: 'bubble',
  tickOrder: 52,
  initRoleState: () => ({
    age: 0,
    nextId: 1,
    bubbles: [],
    pops: [],
  }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;
    const { width, height } = state;

    while (rs.pops.length && tick - rs.pops[0].tick >= POP_FLASH_TICKS) {
      rs.pops.shift();
    }

    // 每隔 4.5 秒朝随机方向吹出 2 个慢漂轻弹的肥皂泡（大夹角错开，避免出生当帧自融）。
    if (ctx.ready(ball, PERIOD)) {
      ctx.cast(ball);
      const baseAngle = ctx.rng.next() * Math.PI * 2;
      const angles = [baseAngle, baseAngle + Math.PI * (0.65 + 0.7 * ctx.rng.next())];
      for (const angle of angles) {
        if (rs.bubbles.length >= MAX_BUBBLES) rs.bubbles.shift();
        rs.bubbles.push({
          id: rs.nextId++,
          x: clamp(ball.x + Math.cos(angle) * 34, NORMAL_RADIUS, width - NORMAL_RADIUS),
          y: clamp(ball.y + Math.sin(angle) * 34, NORMAL_RADIUS, height - NORMAL_RADIUS),
          vx: Math.cos(angle) * BUBBLE_SPEED,
          vy: Math.sin(angle) * BUBBLE_SPEED,
          r: NORMAL_RADIUS,
          giant: false,
          trappedId: null,
          trapUntil: -1,
          lifeTicks: BUBBLE_LIFE,
          born: tick,
        });
      }
      signal(ctx, ball, 'blow', ball);
    }

    // 自由泡泡相遇融合成巨型泡泡（出生 24 tick 后允许融合，范围与伤害翻倍）。
    for (let i = 0; i < rs.bubbles.length; i++) {
      const a = rs.bubbles[i];
      if (!a || a.trappedId != null || a.giant || tick - a.born < 24) continue;
      for (let j = rs.bubbles.length - 1; j > i; j--) {
        const b = rs.bubbles[j];
        if (!b || b.trappedId != null || b.giant || tick - b.born < 24) continue;
        if (dist(a, b) <= a.r + b.r) {
          a.x = (a.x + b.x) / 2;
          a.y = (a.y + b.y) / 2;
          a.vx = (a.vx + b.vx) * 0.5;
          a.vy = (a.vy + b.vy) * 0.5;
          a.r = GIANT_RADIUS;
          a.giant = true;
          a.lifeTicks = BUBBLE_LIFE;
          rs.bubbles.splice(j, 1);
          signal(ctx, ball, 'merge', a);
          break;
        }
      }
    }

    for (let i = rs.bubbles.length - 1; i >= 0; i--) {
      if (!ball.alive) return;
      const bubble = rs.bubbles[i];

      // 已被敌球包裹的泡泡：目标减速慢漂，被其他球或飞行道具戳破/到期时炸裂。
      if (bubble.trappedId != null) {
        const victim = ctx.ballById(bubble.trappedId);
        if (!victim?.alive) {
          rs.bubbles.splice(i, 1);
          continue;
        }
        bubble.x = victim.x;
        bubble.y = victim.y;
        victim.slowUntil = Math.max(victim.slowUntil, tick + 6);

        const hitByBall = state.balls.find(
          (other) => other.alive && other.id !== victim.id && other.phaseUntil <= tick
            && dist(other, victim) <= BALL_RADIUS * 2 + 8,
        );
        const hitByProj =
          state.entities.shards.find((s) => dist(s, victim) <= BALL_RADIUS + bubble.r * 0.5)
          ?? state.entities.missiles.find((m) => dist(m, victim) <= BALL_RADIUS + bubble.r * 0.5);

        if (hitByBall || hitByProj || tick >= bubble.trapUntil) {
          if (hitByBall) {
            const ang = Math.atan2(victim.y - hitByBall.y, victim.x - hitByBall.x);
            victim.vx = Math.cos(ang) * BASE_SPEED * 1.65;
            victim.vy = Math.sin(ang) * BASE_SPEED * 1.65;
          }
          rs.bubbles.splice(i, 1);
          popBubble(ctx, ball, bubble, { x: victim.x, y: victim.y });
        }
        continue;
      }

      // 自由漂浮泡泡：慢速漂移、碰墙轻弹、被飞弹戳破或包裹敌人。
      if (--bubble.lifeTicks <= 0) {
        rs.bubbles.splice(i, 1);
        continue;
      }
      bubble.x += bubble.vx * DT;
      bubble.y += bubble.vy * DT;
      if (bubble.x < bubble.r || bubble.x > width - bubble.r) {
        bubble.x = clamp(bubble.x, bubble.r, width - bubble.r);
        bubble.vx = -bubble.vx;
      }
      if (bubble.y < bubble.r || bubble.y > height - bubble.r) {
        bubble.y = clamp(bubble.y, bubble.r, height - bubble.r);
        bubble.vy = -bubble.vy;
      }
      bounceInside(state.edges, bubble, bubble.r);

      // 飞行道具戳破自由泡泡
      const pricked =
        state.entities.shards.find((s) => dist(s, bubble) <= bubble.r + 6)
        ?? state.entities.missiles.find((m) => dist(m, bubble) <= bubble.r + 6);
      if (pricked) {
        rs.bubbles.splice(i, 1);
        popBubble(ctx, ball, bubble, { x: bubble.x, y: bubble.y });
        continue;
      }

      // 敌人撞进泡泡：暂时裹住慢漂
      const victim = state.balls.find(
        (e) => e.alive && e.factionId !== ball.factionId && e.phaseUntil <= tick
          && dist(e, bubble) <= BALL_RADIUS + bubble.r - 4,
      );
      if (victim) {
        bubble.trappedId = victim.id;
        bubble.trapUntil = tick + TRAP_TICKS;
        victim.slowUntil = Math.max(victim.slowUntil, tick + 12);
        signal(ctx, ball, 'trap', victim);
      }
    }
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.bubbles = [];
    ball.roleState.pops = [];
  },
  getTelemetry(ball) {
    const rs = ball.roleState;
    return {
      kind: 'bubble',
      bubbles: rs.bubbles.length,
      giants: rs.bubbles.filter((b) => b.giant).length,
      castTicksRemaining: Math.max(0, PERIOD - rs.age),
    };
  },
};
