// 震飞：小球被掀到空中，落在起飞点附近的随机空地；空中碰不到任何东西，落地后朝随机方向弹开。
import { AIRBORNE_TICKS } from '../../config/bosses.js';
import { BALL_RADIUS, BASE_SPEED } from '../../config/constants.js';
import { isOpenSpot } from './placement.js';

const LANDING_MIN = 60;
const LANDING_SPREAD = 110;
const LANDING_ATTEMPTS = 10;

function landingSpot({ rng, state }, { x, y }) {
  for (let i = 0; i < LANDING_ATTEMPTS; i++) {
    const angle = rng.next() * Math.PI * 2;
    const reach = LANDING_MIN + rng.next() * LANDING_SPREAD;
    const spot = { x: x + Math.cos(angle) * reach, y: y + Math.sin(angle) * reach };
    if (isOpenSpot(state, spot, BALL_RADIUS)) return spot;
  }
  return { x, y };
}

export function toss(ctx, ball) {
  if (ball.grappleTargetId != null || ball.grappledById != null) ctx.releaseGrapple(ball);
  const spot = landingSpot(ctx, ball);
  ball.airborne = { fromX: ball.x, fromY: ball.y, toX: spot.x, toY: spot.y, untilTick: ctx.tick + AIRBORNE_TICKS };
  ball.phaseUntil = ball.airborne.untilTick;
}

/** 推进空中的球一个 tick，落地时恢复自由移动。 */
export function glide(ctx, ball) {
  const { fromX, fromY, toX, toY, untilTick } = ball.airborne;
  const progress = 1 - (untilTick - ctx.tick) / AIRBORNE_TICKS;
  ball.x = fromX + (toX - fromX) * progress;
  ball.y = fromY + (toY - fromY) * progress;
  ball.trail = [];
  if (ctx.tick < untilTick) return;
  ball.airborne = null;
  const angle = ctx.rng.next() * Math.PI * 2;
  ball.vx = BASE_SPEED * Math.cos(angle);
  ball.vy = BASE_SPEED * Math.sin(angle);
}
