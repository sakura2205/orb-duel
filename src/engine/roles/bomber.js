import { BALL_RADIUS, DT } from '../../config/constants.js';
import { dist } from '../rules/targeting.js';

const PERIOD = 720;
const FUSE_TICKS = 780;
const PASS_COOLDOWN = 24;
const BLAST_RADIUS = 125;
const CARRIER_DAMAGE = 20;
const PASS_BONUS_DAMAGE = 5;
const SELF_DAMAGE_RATIO = 0.25;
const SPLASH_DAMAGE = 14;
const CARRIER_SPEED_BONUS = 0.25;
const BLAST_FLASH_TICKS = 42;

function signal(ctx, ball, action, at = ball) {
  ctx.emit('bomber_bomb', { ballId: ball.id, action, x: at.x, y: at.y });
}

export const bomberPlugin = {
  roleKey: 'bomber',
  tickOrder: 48,
  initRoleState: () => ({
    age: 0,
    bomb: null,
    blasts: [],
  }),
  applyFieldForce(ball, _other, ctx) {
    // 带弹者略微加速（+25% 额外位移），方便甩锅传弹。
    const tick = ctx.tick;
    for (const owner of ctx.state.balls) {
      const isBomber =
        owner.roleKey === 'bomber'
        || (owner.roleKey === 'mimic' && owner.roleState?.copiedKey === 'bomber');
      if (!owner.alive || !isBomber) continue;
      const bomb = owner.roleKey === 'mimic' ? owner.roleState?.subState?.bomb : owner.roleState?.bomb;
      if (bomb && bomb.carrierId === ball.id && bomb.explodeAt > tick) {
        ball.x += ball.vx * DT * CARRIER_SPEED_BONUS;
        ball.y += ball.vy * DT * CARRIER_SPEED_BONUS;
        break;
      }
    }
  },
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;

    while (rs.blasts.length && tick - rs.blasts[0].tick >= BLAST_FLASH_TICKS) {
      rs.blasts.shift();
    }

    // 每隔 6 秒自身携带一颗 4 秒定时炸弹（同球同时至多 1 颗）。
    if (!rs.bomb && ctx.ready(ball, PERIOD)) {
      rs.bomb = {
        carrierId: ball.id,
        explodeAt: tick + FUSE_TICKS,
        passReadyAt: tick + 12,
        passes: 0,
      };
      ctx.cast(ball);
      signal(ctx, ball, 'arm', ball);
    }

    if (!rs.bomb) return;
    const carrier = ctx.ballById(rs.bomb.carrierId);
    if (!carrier?.alive) {
      rs.bomb = null;
      rs.age = 0;
      return;
    }

    // 碰撞传弹：携带炸弹的球体碰到其他存活球时立即转移（倒计时不重置）。
    if (tick >= rs.bomb.passReadyAt) {
      for (const other of state.balls) {
        if (!other.alive || other.id === carrier.id || other.phaseUntil > tick) continue;
        if (dist(carrier, other) <= BALL_RADIUS * 2 + 4) {
          rs.bomb.carrierId = other.id;
          rs.bomb.passReadyAt = tick + PASS_COOLDOWN;
          rs.bomb.passes = (rs.bomb.passes ?? 0) + 1;
          signal(ctx, ball, 'pass', other);
          break;
        }
      }
    }

    // 读秒归零：在当前持有者位置剧烈引爆（每传递一次 +5 伤害；自持仅吃 25% 伤害，周围敌人照常吃范围伤害）。
    if (tick >= rs.bomb.explodeAt) {
      const victim = ctx.ballById(rs.bomb.carrierId) ?? carrier;
      const bonus = (rs.bomb.passes ?? 0) * PASS_BONUS_DAMAGE;
      const carrierDamage = CARRIER_DAMAGE + bonus;
      const splashDamage = SPLASH_DAMAGE + bonus;
      const selfDamage = Math.round(carrierDamage * SELF_DAMAGE_RATIO);
      const at = { x: victim.x, y: victim.y };
      rs.bomb = null;
      rs.age = 0;
      rs.blasts.push({ x: at.x, y: at.y, r: BLAST_RADIUS, tick });
      ctx.emitBlast(ball, at, BLAST_RADIUS, 'bomber_blast', 6);
      signal(ctx, ball, 'detonate', at);

      if (victim.alive) {
        if (victim.id === ball.id) {
          ctx.applyDamage(ball, selfDamage, { source: null, kind: 'bomber_blast' });
        } else {
          ctx.hit(ball, victim, carrierDamage, { kind: 'bomber_blast', reportHit: true });
        }
      }
      if (!ball.alive) return;
      for (const other of state.balls) {
        if (!other.alive || other.id === victim.id || other.factionId === ball.factionId) continue;
        if (dist(at, other) <= BLAST_RADIUS + BALL_RADIUS) {
          ctx.hit(ball, other, splashDamage, { kind: 'bomber_blast', reportHit: true });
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
    ball.roleState.bomb = null;
    ball.roleState.blasts = [];
  },
  getTelemetry(ball, ctx) {
    const rs = ball.roleState;
    return {
      kind: 'bomber',
      bombTicks: rs.bomb ? Math.max(0, rs.bomb.explodeAt - ctx.tick) : 0,
      carrierId: rs.bomb ? rs.bomb.carrierId : null,
      castTicksRemaining: Math.max(0, PERIOD - rs.age),
    };
  },
};
