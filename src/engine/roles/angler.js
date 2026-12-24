import { BALL_RADIUS, BASE_SPEED, DT } from '../../config/constants.js';
import { dist, nearestEnemies } from '../rules/targeting.js';

const PERIOD = 540;
const HOOK_FLOAT_TICKS = 540;
const HOOK_DRIFT_SPEED = 36;
const HOOK_CATCH_RADIUS = BALL_RADIUS + 20;
const YANK_SPEED = BASE_SPEED * 2.15;
const YANK_DAMAGE = 13;
const PUFFER_RADIUS = 118;
const PUFFER_DAMAGE = 14;
const KOI_HEAL = 10;
const BOOT_SPEED = 460;
const BOOT_DAMAGE = 11;
const BOOT_LIFE_TICKS = 300;
const FLASH_TICKS = 48;

function signal(ctx, ball, action, at = ball) {
  ctx.emit('angler_hook', { ballId: ball.id, action, x: at.x, y: at.y });
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export const anglerPlugin = {
  roleKey: 'angler',
  tickOrder: 56,
  initRoleState: () => ({
    age: 360,
    hook: null,
    boots: [],
    catches: [],
  }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;
    const { width, height } = state;

    while (rs.catches.length && tick - rs.catches[0].tick >= FLASH_TICKS) {
      rs.catches.shift();
    }

    const enemies = nearestEnemies(ball, state);

    // 无浮漂在场时每 4.5 秒朝随机位置抛竿，鱼钩漂浮 4.5 秒（540 tick）。
    if (!rs.hook && ctx.ready(ball, PERIOD) && enemies.length) {
      const margin = Math.min(72, Math.floor(Math.min(width, height) * 0.22));
      const hx = margin + ctx.rng.next() * Math.max(20, width - margin * 2);
      const hy = margin + ctx.rng.next() * Math.max(20, height - margin * 2);
      const driftAngle = ctx.rng.next() * Math.PI * 2;
      rs.hook = {
        x: hx,
        y: hy,
        vx: Math.cos(driftAngle) * HOOK_DRIFT_SPEED,
        vy: Math.sin(driftAngle) * HOOK_DRIFT_SPEED,
        born: tick,
        endTick: tick + HOOK_FLOAT_TICKS,
      };
      ctx.cast(ball);
      signal(ctx, ball, 'cast', rs.hook);
    }

    // 推进漂浮中的鱼钩：检测咬钩或满 4.5 秒空军收竿钓奇物。
    if (rs.hook) {
      const hook = rs.hook;
      hook.x += hook.vx * DT;
      hook.y += hook.vy * DT;
      if (hook.x <= 22 || hook.x >= width - 22) {
        hook.x = clamp(hook.x, 22, width - 22);
        hook.vx = -hook.vx;
      }
      if (hook.y <= 22 || hook.y >= height - 22) {
        hook.y = clamp(hook.y, 22, height - 22);
        hook.vy = -hook.vy;
      }

      let bitten = null;
      for (const enemy of enemies) {
        if (!enemy.alive || enemy.phaseUntil > tick) continue;
        if (dist(hook, enemy) <= HOOK_CATCH_RADIUS) {
          bitten = enemy;
          break;
        }
      }

      if (bitten) {
        const pullAngle = Math.atan2(ball.y - bitten.y, ball.x - bitten.x);
        bitten.vx = Math.cos(pullAngle) * YANK_SPEED;
        bitten.vy = Math.sin(pullAngle) * YANK_SPEED;
        rs.catches.push({ kind: 'bite', x: bitten.x, y: bitten.y, tick });
        rs.hook = null;
        signal(ctx, ball, 'bite', bitten);
        ctx.hit(ball, bitten, YANK_DAMAGE, { kind: 'angler_yank', reportHit: true });
        if (!ball.alive) return;
      } else if (tick >= hook.endTick) {
        const hx = hook.x;
        const hy = hook.y;
        rs.hook = null;
        const roll = ctx.rng.next();
        if (roll < 0.4) {
          // 膨胀河豚：原地范围爆炸
          rs.catches.push({ kind: 'puffer', x: hx, y: hy, tick });
          signal(ctx, ball, 'puffer', { x: hx, y: hy });
          ctx.blast(ball, { x: hx, y: hy }, PUFFER_RADIUS, PUFFER_DAMAGE, {
            kind: 'angler_puffer',
            variant: 'angler_puffer',
            reportHit: true,
          });
          if (!ball.alive) return;
        } else if (roll < 0.7) {
          // 锦鲤：垂钓者回血 10 点
          rs.catches.push({ kind: 'koi', x: hx, y: hy, tick });
          signal(ctx, ball, 'koi', { x: hx, y: hy });
          ctx.heal(ball, KOI_HEAL, 'angler_koi');
        } else {
          // 破靴子：朝随机方向高速弹墙飞出砸人
          const angle = ctx.rng.next() * Math.PI * 2;
          rs.boots.push({
            x: hx,
            y: hy,
            vx: Math.cos(angle) * BOOT_SPEED,
            vy: Math.sin(angle) * BOOT_SPEED,
            angle,
            lifeTicks: BOOT_LIFE_TICKS,
          });
          rs.catches.push({ kind: 'boot', x: hx, y: hy, tick });
          signal(ctx, ball, 'boot', { x: hx, y: hy });
        }
      }
    }

    // 推进弹墙飞行的破靴子
    for (let i = rs.boots.length - 1; i >= 0; i--) {
      if (!ball.alive) return;
      const boot = rs.boots[i];
      boot.lifeTicks -= 1;
      if (boot.lifeTicks <= 0) {
        rs.boots.splice(i, 1);
        continue;
      }
      boot.x += boot.vx * DT;
      boot.y += boot.vy * DT;
      boot.angle += 0.22;
      if (boot.x <= 16 || boot.x >= width - 16) {
        boot.x = clamp(boot.x, 16, width - 16);
        boot.vx = -boot.vx;
      }
      if (boot.y <= 16 || boot.y >= height - 16) {
        boot.y = clamp(boot.y, 16, height - 16);
        boot.vy = -boot.vy;
      }
      for (const enemy of enemies) {
        if (!enemy.alive || enemy.phaseUntil > tick) continue;
        if (dist(boot, enemy) <= BALL_RADIUS + 16) {
          const pushAngle = Math.atan2(boot.vy, boot.vx);
          enemy.vx = Math.cos(pushAngle) * BASE_SPEED * 1.45;
          enemy.vy = Math.sin(pushAngle) * BASE_SPEED * 1.45;
          rs.boots.splice(i, 1);
          ctx.hit(ball, enemy, BOOT_DAMAGE, { kind: 'angler_boot', reportHit: true });
          break;
        }
      }
    }
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.hook = null;
    ball.roleState.boots = [];
    ball.roleState.catches = [];
  },
  getTelemetry(ball, ctx) {
    const rs = ball.roleState;
    const hookTicks = rs.hook ? Math.max(0, rs.hook.endTick - ctx.tick) : 0;
    return {
      kind: 'angler',
      hookActive: Boolean(rs.hook),
      hookTicks,
      castTicksRemaining: rs.hook ? hookTicks : Math.max(0, PERIOD - rs.age),
    };
  },
};
