import { BALL_RADIUS, BASE_SPEED, DT } from '../../config/constants.js';
import { SHIELD_MAX } from '../../config/balance.js';
import { bounceInside, isInside, keepInside } from '../rules/arena.js';
import { dist } from '../rules/targeting.js';

const PERIOD = 360;
const MAX_CHESTS = 5;
const CHEST_RADIUS = 22;
const TREASURE_HEAL = 5;
const TREASURE_SHIELD = 3;
const MIMIC_BITE_DAMAGE = 15;
const ENRAGED_BITE_DAMAGE = 17;
const ENRAGED_SPEED = 350;
const ENRAGED_LIFE = 480;
const FLASH_TICKS = 40;

function signal(ctx, ball, action, at = ball) {
  ctx.emit('chest_trigger', { ballId: ball.id, action, x: at.x, y: at.y });
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function spawnChest(ctx, ball) {
  const { width, height } = ctx.state;
  const rs = ball.roleState;
  const pad = 52;
  let x = width / 2;
  let y = height / 2;
  for (let i = 0; i < 10; i++) {
    x = pad + ctx.rng.next() * Math.max(20, width - pad * 2);
    y = pad + ctx.rng.next() * Math.max(20, height - pad * 2);
    if (isInside(ctx.state.edges, x, y, pad) && dist(ball, { x, y }) > 72 && rs.chests.every((c) => dist(c, { x, y }) > 68)) break;
  }
  const kind = ctx.rng.next() < 0.4 ? 'treasure' : 'mimic';
  const chest = {
    id: rs.nextId++,
    x,
    y,
    vx: 0,
    vy: 0,
    kind,
    enraged: false,
    lifeTicks: 0,
    born: ctx.tick,
  };
  keepInside(ctx.state.edges, chest, pad);
  rs.chests.push(chest);
  if (rs.chests.length > MAX_CHESTS) rs.chests.shift();
  ctx.cast(ball);
  signal(ctx, ball, 'spawn', chest);
}

export const chestPlugin = {
  roleKey: 'chest',
  tickOrder: 50,
  initRoleState: () => ({
    age: 0,
    nextId: 1,
    chests: [],
    flashes: [],
  }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;
    const { width, height } = state;

    while (rs.flashes.length && tick - rs.flashes[0].tick >= FLASH_TICKS) {
      rs.flashes.shift();
    }

    if (rs.chests.length < MAX_CHESTS && ctx.ready(ball, PERIOD)) {
      spawnChest(ctx, ball);
    }

    for (let i = rs.chests.length - 1; i >= 0; i--) {
      if (!ball.alive) return;
      const chest = rs.chests[i];
      // 刚刷出 18 tick 内避免立刻被身旁球瞬间秒吞。
      if (!chest.enraged && tick - chest.born < 18) continue;

      if (chest.enraged) {
        if (--chest.lifeTicks <= 0) {
          rs.chests.splice(i, 1);
          continue;
        }
        chest.x += chest.vx * DT;
        chest.y += chest.vy * DT;
        if (chest.x < CHEST_RADIUS || chest.x > width - CHEST_RADIUS) {
          chest.x = clamp(chest.x, CHEST_RADIUS, width - CHEST_RADIUS);
          chest.vx = -chest.vx;
        }
        if (chest.y < CHEST_RADIUS || chest.y > height - CHEST_RADIUS) {
          chest.y = clamp(chest.y, CHEST_RADIUS, height - CHEST_RADIUS);
          chest.vy = -chest.vy;
        }
        bounceInside(state.edges, chest, CHEST_RADIUS);
        const victim = state.balls.find(
          (b) => b.alive && b.factionId !== ball.factionId && b.phaseUntil <= tick
            && dist(chest, b) <= BALL_RADIUS + CHEST_RADIUS,
        );
        if (victim) {
          rs.chests.splice(i, 1);
          rs.flashes.push({ kind: 'bite', x: victim.x, y: victim.y, tick });
          const ang = Math.atan2(victim.y - chest.y, victim.x - chest.x);
          victim.vx = Math.cos(ang) * BASE_SPEED * 1.4;
          victim.vy = Math.sin(ang) * BASE_SPEED * 1.4;
          signal(ctx, ball, 'bite', victim);
          ctx.hit(ball, victim, ENRAGED_BITE_DAMAGE, { kind: 'chest_bite', reportHit: true });
        }
        continue;
      }

      // 静止神秘宝箱：敌我皆可撞开，外观一致。
      const opener = state.balls.find(
        (b) => b.alive && b.phaseUntil <= tick && dist(chest, b) <= BALL_RADIUS + CHEST_RADIUS,
      );
      if (!opener) continue;

      if (chest.kind === 'treasure') {
        rs.chests.splice(i, 1);
        rs.flashes.push({ kind: 'treasure', x: chest.x, y: chest.y, tick });
        ctx.heal(opener, TREASURE_HEAL, 'chest_treasure');
        opener.shield = Math.min(SHIELD_MAX, opener.shield + TREASURE_SHIELD);
        signal(ctx, ball, 'treasure', opener);
      } else if (opener.id === ball.id) {
        // 拟态箱本体撞到「拟态怪」→ 激怒并沿随机方向弹射为移动咬人箱！
        const ang = ctx.rng.next() * Math.PI * 2;
        chest.enraged = true;
        chest.vx = Math.cos(ang) * ENRAGED_SPEED;
        chest.vy = Math.sin(ang) * ENRAGED_SPEED;
        chest.lifeTicks = ENRAGED_LIFE;
        chest.x = clamp(chest.x + Math.cos(ang) * 28, CHEST_RADIUS, width - CHEST_RADIUS);
        chest.y = clamp(chest.y + Math.sin(ang) * 28, CHEST_RADIUS, height - CHEST_RADIUS);
        keepInside(state.edges, chest, CHEST_RADIUS);
        signal(ctx, ball, 'enrage', chest);
      } else {
        // 敌人撞开「拟态怪」→ 咬伤 13 点并弹飞！
        rs.chests.splice(i, 1);
        rs.flashes.push({ kind: 'bite', x: opener.x, y: opener.y, tick });
        const ang = Math.atan2(opener.y - chest.y, opener.x - chest.x);
        opener.vx = Math.cos(ang) * BASE_SPEED * 1.5;
        opener.vy = Math.sin(ang) * BASE_SPEED * 1.5;
        signal(ctx, ball, 'bite', opener);
        ctx.hit(ball, opener, MIMIC_BITE_DAMAGE, { kind: 'chest_bite', reportHit: true });
      }
    }
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.chests = [];
    ball.roleState.flashes = [];
  },
  getTelemetry(ball) {
    const rs = ball.roleState;
    return {
      kind: 'chest',
      chests: rs.chests.length,
      enraged: rs.chests.filter((c) => c.enraged).length,
      castTicksRemaining: Math.max(0, PERIOD - rs.age),
    };
  },
};
