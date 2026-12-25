// 跳跳蛙：每隔一会儿朝随机方向起跳，空中谁也碰不到，落地震开一圈水花并留下荷叶；踩到荷叶立刻再跳。
import { BALL_RADIUS, BASE_SPEED } from '../../config/constants.js';
import { enemiesOf, isTouching } from '../rules/targeting.js';

const PERIOD = 240;
const FIRST_DELAY = 120;
const AIR_TICKS_MIN = 48;
const AIR_TICKS_SPREAD = 48;
const LEAP_PACE = 1.5;

const SPLASH_RADIUS = 165;
const SPLASH_DAMAGE = 17;
const CHAIN_DAMAGE = 2;         // 连跳每次多加的伤害
const CHAIN_MAX = 4;

const PAD_RADIUS = 26;
const PAD_LIMIT = 6;
const PAD_TICKS = 1500;
const PAD_READY_TICKS = 60;

function signal(ctx, ball, action, at) {
  ctx.emit('frog_leap', { ballId: ball.id, action, x: at.x, y: at.y });
}

const canLeap = (ball, tick) => ball.frozenTicks <= 0 && ball.grappledById == null && !(ball.stasisUntil > tick);

function leap(ctx, ball, chain) {
  const rs = ball.roleState;
  const angle = ctx.rng.next() * Math.PI * 2;
  ball.vx = BASE_SPEED * Math.cos(angle);
  ball.vy = BASE_SPEED * Math.sin(angle);
  Object.assign(rs, {
    age: 0, chain, leaptAt: ctx.tick, landAt: ctx.tick + AIR_TICKS_MIN + ctx.randomInt(AIR_TICKS_SPREAD + 1),
  });
  ball.phaseUntil = rs.landAt;
  ctx.cast(ball);
  signal(ctx, ball, chain ? 'chain' : 'leap', ball);
}

function land(ctx, ball) {
  const rs = ball.roleState;
  rs.landAt = null;
  rs.splash = { x: ball.x, y: ball.y, born: ctx.tick };
  rs.pads.push({ x: ball.x, y: ball.y, born: ctx.tick });
  if (rs.pads.length > PAD_LIMIT) rs.pads.shift();
  signal(ctx, ball, 'splash', ball);
  for (const enemy of enemiesOf(ball, ctx.state)) {
    if (!isTouching(ball, SPLASH_RADIUS, enemy, ctx.tick)) continue;
    ctx.hit(ball, enemy, SPLASH_DAMAGE + rs.chain * CHAIN_DAMAGE, { kind: 'frog_splash', reportHit: true });
    if (!ball.alive) return;
  }
}

export const frogPlugin = {
  roleKey: 'frog',
  tickOrder: 72,
  initRoleState: () => ({
    age: PERIOD - FIRST_DELAY, chain: 0, leaptAt: 0, landAt: null, pads: [], splash: null,
  }),
  getSpeedMultiplier(ball) {
    return ball.roleState.landAt === null ? 1 : LEAP_PACE;
  },
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { tick } = ctx;
    rs.pads = rs.pads.filter((pad) => tick - pad.born < PAD_TICKS);
    if (rs.landAt !== null) {
      if (tick >= rs.landAt) land(ctx, ball);
      return;
    }
    if (ctx.ready(ball, PERIOD)) {
      leap(ctx, ball, 0);
      return;
    }
    if (!canLeap(ball, tick)) return;
    const index = rs.pads.findIndex((pad) => tick - pad.born >= PAD_READY_TICKS && isTouching(pad, PAD_RADIUS - BALL_RADIUS, ball, tick));
    if (index < 0) return;
    rs.pads.splice(index, 1);
    leap(ctx, ball, Math.min(CHAIN_MAX, rs.chain + 1));
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    Object.assign(ball.roleState, { pads: [], landAt: null });
    ball.phaseUntil = -1;
  },
  getTelemetry(ball, ctx) {
    const { age, chain, landAt } = ball.roleState;
    return {
      kind: 'frog',
      chain,
      airTicks: landAt === null ? 0 : Math.max(0, landAt - ctx.tick),
      castTicksRemaining: Math.max(0, PERIOD - age),
    };
  },
};
