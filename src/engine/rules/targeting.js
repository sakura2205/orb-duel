// 目标选择与敌我判定规则（阶段 2.1 引擎内核）。
// 全引擎的敌我判断统一走 isEnemy（比较 factionId）；FFA 下每球独立阵营，
// 与基线「非我即敌」行为完全等价，同时为未来团队模式预留扩容位。
import { BALL_RADIUS, BASE_SPEED } from '../../config/constants.js';

/** 敌我判定：两球阵营不同即为敌人。 */
export function isEnemy(a, b) {
  return a.factionId !== b.factionId;
}

/** 友方判定。 */
export function isAlly(a, b) {
  return a.factionId === b.factionId;
}

/** 存活判断（hp > 0 与 alive 一致）。 */
export function isAlive(ball) {
  return ball.alive && ball.hp > 0;
}

/** 两点距离。 */
export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 点到线段 ab 的最短距离。 */
export function distToSegment(point, a, b) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const along = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1);
  const t = Math.min(1, Math.max(0, along));
  return dist(point, { x: a.x + dx * t, y: a.y + dy * t });
}

/** 半径为 radius 的弹体或物件是否碰到这颗球；虚化与潜水中的球碰不到。 */
export function isTouching(body, radius, target, tick) {
  return isAlive(target) && !(target.phaseUntil > tick) && dist(body, target) <= BALL_RADIUS + radius;
}

/** a 指向 b 的角度。 */
export function angleTo(a, b) {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

/** ball 的全部存活敌人（不含自己），按与 ball 的距离升序。 */
export function nearestEnemies(ball, state) {
  return state.balls
    .filter((other) => other !== ball && isAlive(other) && isEnemy(ball, other))
    .sort((a, b) => dist(a, ball) - dist(b, ball));
}

/** 最近敌人；无敌人时返回 null。 */
export function nearestEnemy(ball, state) {
  return nearestEnemies(ball, state)[0] ?? null;
}

/** 全部存活敌人（不含自己，不排序）。 */
export function enemiesOf(ball, state) {
  return state.balls.filter((other) => other !== ball && isAlive(other) && isEnemy(ball, other));
}

/** 全部存活球（不含自己，不排序）。 */
export function othersOf(ball, state) {
  return state.balls.filter((other) => other !== ball && isAlive(other));
}

/** 带角度散布的瞄准：返回 { vx, vy }，速度固定 BASE_SPEED。 */
export function aimVelocity(from, to, spread, rng) {
  const angle = angleTo(from, to) + (rng.next() - 0.5) * spread;
  return { vx: BASE_SPEED * Math.cos(angle), vy: BASE_SPEED * Math.sin(angle) };
}
