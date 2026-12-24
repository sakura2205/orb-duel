import { BASE_SPEED } from '../../config/constants.js';
import { dist, nearestEnemies } from '../rules/targeting.js';

const PERIOD = 960;
const DIVE = 240;
const BITE_DAMAGE = 7;

function signal(ctx, ball, action, at = ball) {
  ctx.emit('hunter_hunt', { ballId: ball.id, action, x: at.x, y: at.y });
}

function prey(ball, state) {
  return nearestEnemies(ball, state).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
}

function dive(ctx, ball) {
  ball.phaseUntil = ctx.tick + DIVE;
  // 相位只避开碰撞和部分技能，潜水全程另需无敌。
  ball.furyUntil = ball.phaseUntil;
  ball.roleState.age = 0;
  ball.trail = [];
  ctx.cast(ball);
  signal(ctx, ball, 'dive');
}

function surface(ctx, ball, target) {
  const rs = ball.roleState;
  ball.phaseUntil = -1;
  rs.targetId = null;
  ball.trail = [];
  const angle = Math.atan2(ball.vy, ball.vx);
  ball.vx = BASE_SPEED * Math.cos(angle);
  ball.vy = BASE_SPEED * Math.sin(angle);
  if (!target || dist(ball, target) > 84) {
    signal(ctx, ball, 'miss');
    return;
  }
  const execute = target.hp < target.maxHp * 0.25;
  rs.bite = { x: target.x, y: target.y, tick: ctx.tick };
  signal(ctx, ball, execute ? 'execute' : 'bite', target);
  const dealt = ctx.hit(ball, target, execute ? BITE_DAMAGE * 2 : BITE_DAMAGE, { kind: 'hunter_bite' });
  if (!ball.alive) return;
  if (!target.alive) dive(ctx, ball);
  else if (dealt > 0) rs.bleed = { targetId: target.id, next: ctx.tick + 120, left: 3 };
}

export const hunterPlugin = {
  roleKey: 'hunter',
  tickOrder: 34,
  initRoleState: () => ({ age: 0, targetId: null, bleed: null, bite: null }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const tick = ctx.tick;
    if (rs.bite && tick - rs.bite.tick > 60) rs.bite = null;
    if (rs.bleed && tick >= rs.bleed.next) {
      const victim = ctx.ballById(rs.bleed.targetId);
      rs.bleed.next += 120;
      if (--rs.bleed.left === 0 || !victim?.alive) rs.bleed = null;
      if (victim?.alive) {
        ctx.hit(ball, victim, 3, { kind: 'hunter_bleed' });
        if (!ball.alive) return;
        if (!victim.alive) {
          rs.bleed = null;
          dive(ctx, ball);
        }
      }
    }
    if (ctx.ready(ball, PERIOD)) dive(ctx, ball);
    if (ball.phaseUntil < 0) return;
    const target = prey(ball, ctx.state);
    if (tick >= ball.phaseUntil) {
      surface(ctx, ball, target);
      return;
    }
    if (!target) return;
    rs.targetId = target.id;
    const angle = Math.atan2(target.y - ball.y, target.x - ball.x);
    const progress = 1 - (ball.phaseUntil - tick) / DIVE;
    const speed = Math.min(BASE_SPEED * (0.9 + 1.5 * progress), dist(ball, target) * 120);
    ball.vx = speed * Math.cos(angle);
    ball.vy = speed * Math.sin(angle);
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) { ball.furyUntil = -1; },
  getTelemetry(ball, ctx) {
    return { kind: 'hunter', diveTicks: Math.max(0, ball.phaseUntil - ctx.tick),
      castTicksRemaining: Math.max(0, PERIOD - ball.roleState.age) };
  },
};
