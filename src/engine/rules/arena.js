// 场地边界：非矩形场地在外接矩形之内再加一圈直边，边框可以往里凹。每条边 { nx, ny, d, x, y, length, reflex }：
// (nx, ny) 是朝外的单位法线，nx·x + ny·y = d 是所在直线，(x, y) 是起点，reflex 表示起点处的角往里凹。
// 外接矩形仍由各处原有的宽高判断处理；矩形场地没有额外的边，这里的函数全部直接放行。
import { BALL_RADIUS } from '../../config/constants.js';

/** 误差容限：正好贴边不算越界。 */
const EPSILON = 1e-6;
/** 尖角处两条边会互相推挤，反复修正直到同时满足。 */
const SETTLE_PASSES = 24;

/** 由顺时针（屏幕坐标）顶点列表得到全部边。 */
export function edgesOf(outline) {
  const edges = outline.map(({ x, y }, i) => {
    const to = outline[(i + 1) % outline.length];
    const length = Math.hypot(to.x - x, to.y - y);
    const nx = (to.y - y) / length;
    const ny = (x - to.x) / length;
    return { nx, ny, d: nx * x + ny * y, x, y, length };
  });
  edges.forEach((edge, i) => {
    const before = edges.at(i - 1);
    edge.reflex = before.nx * edge.ny - before.ny * edge.nx < 0;
  });
  return edges;
}

/** 点投影到这条边上时离起点多远。 */
function alongEdge(edge, x, y) {
  return (y - edge.y) * edge.nx - (x - edge.x) * edge.ny;
}

/** 点离场地边缘还有多远（越界为负），以及最近处的朝内法线。 */
function nearestBorder(edges, x, y) {
  let distance = Infinity;
  let gap = Infinity;
  let normalX = 0;
  let normalY = 0;
  for (const edge of edges) {
    const along = alongEdge(edge, x, y);
    if (along > edge.length) continue;
    if (along >= 0) {
      const inward = edge.d - edge.nx * x - edge.ny * y;
      if (Math.abs(inward) >= distance) continue;
      distance = Math.abs(inward);
      gap = inward;
      normalX = -edge.nx;
      normalY = -edge.ny;
      continue;
    }
    // 最近的是顶点：凹角的顶点只有从场内才会最近，凸角的只有从场外才会。
    const away = Math.hypot(x - edge.x, y - edge.y);
    if (away >= distance) continue;
    distance = away;
    gap = edge.reflex ? away : -away;
    normalX = (x - edge.x) / gap;
    normalY = (y - edge.y) / gap;
  }
  return { gap, normalX, normalY };
}

/** 该点是否在边界以内，且至少留出 margin 的距离。 */
export function isInside(edges, x, y, margin = 0) {
  return !edges.length || nearestBorder(edges, x, y).gap >= margin - EPSILON;
}

/** 把越界的点推回场内；返回最先碰到的边界的朝内法线，未越界返回 null。 */
export function keepInside(edges, point, margin) {
  if (!edges.length) return null;
  let contact = null;
  for (let pass = 0; pass < SETTLE_PASSES; pass++) {
    const { gap, normalX, normalY } = nearestBorder(edges, point.x, point.y);
    if (gap >= margin - EPSILON) break;
    point.x += normalX * (margin - gap);
    point.y += normalY * (margin - gap);
    contact ??= { normalX, normalY };
  }
  return contact;
}

/**
 * 射线最先碰到的边：距离与朝内法线；limit 之前没有则返回 null。
 * pad 让射线提前停下；从凹角旁擦过、碰不到内缩后的边时，以边本身为准。
 */
export function castToBorder(edges, { x, y, dx, dy, pad = 0, limit = Infinity }) {
  let nearest = null;
  for (const edge of edges) {
    const approach = edge.nx * dx + edge.ny * dy;
    if (approach <= EPSILON) continue;
    const gap = edge.d - edge.nx * x - edge.ny * y;
    for (const inset of pad ? [pad, 0] : [0]) {
      const t = Math.max(0, gap - inset) / approach;
      const along = alongEdge(edge, x + dx * t, y + dy * t);
      if (gap < -EPSILON || along < -EPSILON || along > edge.length + EPSILON) continue;
      if (t < (nearest?.t ?? limit)) nearest = { t, normalX: -edge.nx, normalY: -edge.ny };
      break;
    }
  }
  return nearest;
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

/** 弹体撞到外接矩形或场地边框时推回场内并反弹。 */
export function bounceInArena(body, margin, { width, height, edges }) {
  if (body.x < margin || body.x > width - margin) {
    body.x = Math.min(width - margin, Math.max(margin, body.x));
    body.vx = -body.vx;
  }
  if (body.y < margin || body.y > height - margin) {
    body.y = Math.min(height - margin, Math.max(margin, body.y));
    body.vy = -body.vy;
  }
  bounceInside(edges, body, margin);
}

/** 穿出场地的点沿来路退到对侧的边上重新进场，速度必然朝内；未越界返回 false。 */
export function wrapAcross(edges, body) {
  if (!keepInside(edges, body, 0)) return false;
  const hit = castToBorder(edges, { x: body.x, y: body.y, dx: -body.vx, dy: -body.vy });
  if (hit) {
    body.x -= body.vx * hit.t;
    body.y -= body.vy * hit.t;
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
