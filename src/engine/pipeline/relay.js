// 车轮战换人：某队场上的球倒下后，同一 tick 由该队下一名候补上场，其余球带着当前血量继续打。
import { launchBall, spawnBall, spawnPoints } from '../state.js';

/** 每次换人比较几个出生点，取离场上存活球最远的一个。 */
const ENTRY_CANDIDATES = 4;

/** 被换下的球再留在快照里多久，留给阵亡特效收尾；之后不再输出，免得人越换越多拖慢画面。 */
const LINGER_TICKS = 600;

const isStanding = (ball) => ball.alive && ball.hp > 0;

function entryPoint({ balls, width, height, rng, terrain, edges }) {
  const standing = balls.filter(isStanding);
  const room = ({ x, y }) => Math.min(...standing.map((ball) => Math.hypot(ball.x - x, ball.y - y)));
  return spawnPoints(ENTRY_CANDIDATES, width, height, rng, terrain, edges)
    .reduce((best, point) => (room(point) > room(best) ? point : best));
}

/** 这颗球是否还要出现在快照里。 */
export function isOnStage({ replacedAt = null }, tick) {
  return replacedAt === null || tick - replacedAt < LINGER_TICKS;
}

export function fieldReserves(ctx) {
  const { state } = ctx;
  if (!state.reserves.length) return;
  const standing = new Set(state.balls.filter(isStanding).map((ball) => ball.factionId));
  for (const factionId of new Set(state.reserves.map((seat) => seat.factionId))) {
    if (standing.has(factionId)) continue;
    for (const ball of state.balls) {
      if (ball.factionId === factionId) ball.replacedAt ??= state.tick;
    }
    const [seat] = state.reserves.splice(state.reserves.findIndex((next) => next.factionId === factionId), 1);
    const ball = spawnBall(ctx, seat, entryPoint(state));
    launchBall(state, ball);
    ctx.emit('ball_entered', { ballId: ball.id, factionId, x: ball.x, y: ball.y });
  }
}
