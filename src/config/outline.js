// 多边形轮廓的几何计算：顶点按屏幕坐标顺时针排列，可以往里凹，不能自相交。

/** 顶点内角的下限：再尖球就会夹在里面。 */
export const CORNER_ANGLE_MIN = (20 * Math.PI) / 180;
const SIDE_MIN = 2;

/** 带符号面积，顺时针为正。 */
export function areaOf(outline) {
  return outline.reduce((sum, from, i) => {
    const to = outline[(i + 1) % outline.length];
    return sum + (from.x * to.y - to.x * from.y) / 2;
  }, 0);
}

/** 在顶点 b 处转过的角度，顺时针为正。 */
export function turnAt(a, b, c) {
  const inX = b.x - a.x;
  const inY = b.y - a.y;
  const outX = c.x - b.x;
  const outY = c.y - b.y;
  return Math.atan2(inX * outY - inY * outX, inX * outX + inY * outY);
}

/** 线段 ab 与 cd 的交点；没有相交返回 null。 */
export function crossingOf(a, b, c, d) {
  const abX = b.x - a.x;
  const abY = b.y - a.y;
  const cdX = d.x - c.x;
  const cdY = d.y - c.y;
  const cross = abX * cdY - abY * cdX;
  if (cross === 0) return null;
  const s = ((c.x - a.x) * cdY - (c.y - a.y) * cdX) / cross;
  const t = ((c.x - a.x) * abY - (c.y - a.y) * abX) / cross;
  return s >= 0 && s <= 1 && t >= 0 && t <= 1 ? { x: a.x + abX * s, y: a.y + abY * s } : null;
}

/** 第一处自相交：两条边的下标与交点；没有则返回 null。 */
export function selfCrossing(outline) {
  const count = outline.length;
  for (let i = 0; i < count; i++) {
    for (let j = i + 2; j < count; j++) {
      if (i === 0 && j === count - 1) continue;
      const point = crossingOf(outline[i], outline[i + 1], outline[j], outline[(j + 1) % count]);
      if (point) return { i, j, point };
    }
  }
  return null;
}

/** 顶点是否顺时针围成一圈、不自相交，也没有过尖的角。 */
export function isOutlineValid(outline) {
  const count = outline.length;
  if (count < 3 || areaOf(outline) <= 0) return false;
  const smooth = outline.every((b, i) => {
    const a = outline[(i + count - 1) % count];
    return Math.hypot(b.x - a.x, b.y - a.y) >= SIDE_MIN
      && Math.PI - Math.abs(turnAt(a, b, outline[(i + 1) % count])) >= CORNER_ANGLE_MIN;
  });
  return smooth && !selfCrossing(outline);
}

/** 点是否在轮廓以内。 */
export function isInsideOutline(outline, x, y) {
  let inside = false;
  outline.forEach((from, i) => {
    const to = outline[(i + 1) % outline.length];
    if (from.y > y !== to.y > y && x < from.x + ((y - from.y) * (to.x - from.x)) / (to.y - from.y)) inside = !inside;
  });
  return inside;
}

/** 轮廓上离该点最近的位置。 */
export function nearestOnOutline(outline, x, y) {
  let nearest = null;
  let best = Infinity;
  outline.forEach((from, i) => {
    const to = outline[(i + 1) % outline.length];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const along = ((x - from.x) * dx + (y - from.y) * dy) / (dx * dx + dy * dy);
    const t = Math.min(1, Math.max(0, along));
    const point = { x: from.x + dx * t, y: from.y + dy * t };
    const distance = Math.hypot(point.x - x, point.y - y);
    if (distance >= best) return;
    best = distance;
    nearest = point;
  });
  return nearest;
}
