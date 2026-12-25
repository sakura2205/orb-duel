import { BALL_RADIUS, BASE_SPEED } from '../../config/constants.js';
import { isInside } from '../rules/arena.js';

const WIDTH = 190;
const SPEED = 540;
const DAMAGE = 9;
const SECONDARY = 4;
const SURF = 60;

// ±1 表示向右/左，±2 表示向下/上。每道浪独立记录命中，可交叉穿行。
function launch(ctx, ball, dx, dy) {
  const rs = ball.roleState;
  const flow = dx || dy * 2;
  rs.flow = flow;
  rs.waves.push({
    x: ball.x - dx * BALL_RADIUS, y: ball.y - dy * BALL_RADIUS,
    dx, dy, width: WIDTH, hits: {}, struck: false,
  });
  ctx.cast(ball);
  ctx.emit('tide_wave', { ballId: ball.id, direction: flow, damage: DAMAGE });
}

export const tidePlugin = {
  roleKey: 'tide',
  initRoleState: () => ({ flow: 0, waves: [], lastAt: -1 }),
  onWallBounce(ball, { edgeX, edgeY, hitBarrier, normalX, normalY }, ctx) {
    if (edgeX) launch(ctx, ball, edgeX, 0);
    if (edgeY) launch(ctx, ball, 0, edgeY);
    if (!edgeX && !edgeY && hitBarrier) launch(ctx, ball, normalX, normalY);
    return 0;
  },
  onTick(ball, ctx) {
    const { state, tick } = ctx;
    const waves = ball.roleState.waves;
    for (let i = waves.length - 1; i >= 0; i--) {
      const w = waves[i];
      w.x += w.dx * SPEED / 120;
      w.y += w.dy * SPEED / 120;
      for (const t of state.balls) {
        if (!ball.alive) return;
        if (!t.alive || w.hits[t.id] || (t !== ball && t.factionId === ball.factionId)) continue;
        // 点到有限浪头线段的距离，浪尾的泡沫不参与命中。
        const along = (t.x - w.x) * w.dx + (t.y - w.y) * w.dy;
        const across = (t.y - w.y) * w.dx - (t.x - w.x) * w.dy;
        if (Math.hypot(along, Math.max(0, Math.abs(across) - w.width / 2)) > BALL_RADIUS) continue;
        w.hits[t.id] = true;
        if (t === ball) {
          t.surfUntil = Math.max(t.surfUntil, tick + SURF);
          continue;
        }
        ctx.hit(ball, t, w.struck ? SECONDARY : DAMAGE, { kind: 'tide_wave' });
        w.struck = true;
        const angle = Math.atan2(t.vy + w.dy * 440, t.vx + w.dx * 440);
        t.vx = BASE_SPEED * Math.cos(angle);
        t.vy = BASE_SPEED * Math.sin(angle);
      }
      if (w.x < 0 || w.y < 0 || w.x > state.width || w.y > state.height
        || !isInside(state.edges, w.x, w.y, -BALL_RADIUS)) waves.splice(i, 1);
    }
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) { ball.roleState.waves = []; },
  getTelemetry(ball, ctx) {
    return { kind: 'tide', flow: ball.roleState.flow, waveCount: ball.roleState.waves.length,
      surfTicks: Math.max(0, ball.surfUntil - ctx.tick) };
  },
  tickOrder: 180,
};
