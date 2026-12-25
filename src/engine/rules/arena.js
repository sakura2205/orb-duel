// 场地边界：非矩形场地在外接矩形之内再加若干条直边，每条边是一个半平面 { nx, ny, d }，
// 满足 nx·x + ny·y ≤ d 的点在场内，(nx, ny) 是朝外的单位法线。
// 外接矩形仍由各处原有的宽高判断处理；矩形场地没有额外的边，这里的函数全部直接放行。
import { BALL_RADIUS } from '../../config/constants.js';

/** 误差容限：正好贴边不算越界。 */
const EPSILON = 1e-6;
/** 尖角处两条边会互相推挤，反复修正直到同时满足。 */
const SETTLE_PASSES = 12;

/** 由顺时针（屏幕坐标）顶点列表得到全部边。 */
export function edgesOf(outline) {
  return outline.map((from, i) => {
    const to = outline[(i + 1) % outline.length];
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const nx = (to.y - from.y) / length;
    const ny = (from.x - to.x) / length;
    return { nx, ny, d: nx * from.x + ny * from.y };
  });
}

/** 点离这条边还有多远，越界为负。 */
function gapTo(edge, x, y) {
  return edge.d - edge.nx * x - edge.ny * y;
}

/** 该点是否在全部边以内，且至少留出 margin 的距离。 */
export function isInside(edges, x, y, margin = 0) {
  return edges.every((edge) => gapTo(edge, x, y) >= margin - EPSILON);
}

/** 把越界的点推回场内；返回最先碰到的边的朝内法线，未越界返回 null。 */
export function keepInside(edges, point, margin) {
  let contact = null;
  for (let pass = 0; pass < SETTLE_PASSES; pass++) {
    let moved = false;
    for (const edge of edges) {
      const depth = margin - gapTo(edge, point.x, point.y);
      if (depth <= EPSILON) continue;
      point.x -= edge.nx * depth;
      point.y -= edge.ny * depth;
      contact ??= { normalX: -edge.nx, normalY: -edge.ny };
      moved = true;
    }
    if (!moved) break;
  }
  return contact;
}

/** 速度若仍朝向墙内，按法线镜面反射。 */
export function reflect(body, { normalX, normalY }) {
  const inward = body.vx * normalX + body.vy * normalY;
  if (inward >= 0) return;
  body.vx -= 2 * inward * normalX;
  body.vy -= 2 * inward * normalY;
}

/** 越界时推回场内并反弹；返回朝内法线，未越界返回 null。 */
export function bounceInside(edges, body, margin) {
  const contact = keepInside(edges, body, margin);
  if (contact) reflect(body, contact);
  return contact;
}

/** 穿出场地的点沿来路退到对侧的边上重新进场，速度必然朝内；未越界返回 false。 */
export function wrapAcross(edges, body) {
  if (!keepInside(edges, body, 0)) return false;
  let travel = Infinity;
  for (const edge of edges) {
    const retreat = -(edge.nx * body.vx + edge.ny * body.vy);
    if (retreat > EPSILON) travel = Math.min(travel, Math.max(0, gapTo(edge, body.x, body.y)) / retreat);
  }
  if (Number.isFinite(travel)) {
    body.x -= body.vx * travel;
    body.y -= body.vy * travel;
  }
  return true;
}

/** 球是否贴着场地边界，slack 为额外放宽的距离。 */
export function isAtBorder({ width, height, edges }, ball, slack) {
  const reach = BALL_RADIUS + slack;
  return ball.x <= reach
    || ball.x >= width - reach
    || ball.y <= reach
    || ball.y >= height - reach
    || !isInside(edges, ball.x, ball.y, reach);
}
