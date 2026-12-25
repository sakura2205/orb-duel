// 地图工坊的画面：场地、地形、选中框与各种拖动点，以及屏幕坐标与场地坐标的换算。
import { BALL_RADIUS } from '../../config/constants.js';
import { customOutline, resolveArena } from '../../config/custom-map.js';
import { turnAt } from '../../config/outline.js';
import { FREE_SHAPE } from '../../config/shapes.js';
import { circle, line, ring } from './primitives.js';
import { clipToOutline, drawOutline, drawTerrain } from './terrain.js';

const VIEW_PADDING = 34;
const GRID_STEP = 100;
const HANDLE_RADIUS = 7;
/** 手指点选的容差（屏幕像素）。 */
const TOUCH_SLOP = 18;
const ACCENT = '#ffdb39';
/** 手绘边框转过这么多才算一个可以拖动的角。 */
const CORNER_TURN_MIN = (35 * Math.PI) / 180;
const DANGER = '#ff384d';

/** 让整张地图居中显示的视图；角上的点要露在画布以内。 */
export function fitView({ width, height }, viewWidth, viewHeight) {
  const zoom = Math.max(0.05, Math.min(
    (viewWidth - 2 * VIEW_PADDING) / width,
    (viewHeight - 2 * VIEW_PADDING) / height,
  ));
  return { zoom, left: (viewWidth - width * zoom) / 2, top: (viewHeight - height * zoom) / 2 };
}

export function toArena({ zoom, left, top }, screenX, screenY) {
  return { x: (screenX - left) / zoom, y: (screenY - top) / zoom };
}

/** 可以拖动的角的下标；手绘边框的弧线由许多小段组成，只取明显的转角。 */
function cornerHandles({ shape, corners }) {
  return corners.map((_, i) => i).filter((i) => shape !== FREE_SHAPE
    || Math.abs(turnAt(corners.at(i - 1), corners[i], corners[(i + 1) % corners.length])) >= CORNER_TURN_MIN);
}

/** 选中地形上调整大小的拖动点。 */
function sizeHandles(item) {
  if (item.r) return [{ field: 'r', x: item.x + item.r * Math.SQRT1_2, y: item.y + item.r * Math.SQRT1_2 }];
  const angle = (item.angle * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [
    { field: 'halfX', x: item.x + cos * item.halfX, y: item.y + sin * item.halfX },
    { field: 'halfY', x: item.x - sin * item.halfY, y: item.y + cos * item.halfY },
  ];
}

/** 场地坐标换到地形自身朝向里的偏移。 */
function localOffset(item, { x, y }) {
  const angle = ((item.angle ?? 0) * Math.PI) / 180;
  const dx = x - item.x;
  const dy = y - item.y;
  return { along: dx * Math.cos(angle) + dy * Math.sin(angle), across: dy * Math.cos(angle) - dx * Math.sin(angle) };
}

/** 把尺寸拖动点拉到指定位置时对应的尺寸。 */
export function sizeAt(item, field, point) {
  const { along, across } = localOffset(item, point);
  if (field === 'r') return Math.hypot(along, across);
  return Math.abs(field === 'halfX' ? along : across);
}

const areaOf = (item) => (item.r ? Math.PI * item.r ** 2 : 4 * item.halfX * item.halfY);

function covers(item, point, slop) {
  const { along, across } = localOffset(item, point);
  if (item.r) return Math.hypot(along, across) <= Math.max(item.r, slop);
  return Math.abs(along) <= Math.max(item.halfX, slop) && Math.abs(across) <= Math.max(item.halfY, slop);
}

/**
 * 该位置点中了什么：选中地形的尺寸点、边框的角、参考小球、地形，或什么都没有。
 * 地形重叠时取最小的一块，大片冰面不会挡住上面的石柱。
 */
export function hitTest({ map, item, ball }, point, zoom) {
  const slop = TOUCH_SLOP / zoom;
  const isNear = (target) => Math.hypot(target.x - point.x, target.y - point.y) <= slop;
  const handle = item ? sizeHandles(item).find(isNear) : null;
  if (handle) return { type: 'size', field: handle.field };
  const corner = cornerHandles(map).find((i) => isNear(map.corners[i]));
  if (corner !== undefined) return { type: 'corner', index: corner };
  if (Math.hypot(ball.x - point.x, ball.y - point.y) <= Math.max(BALL_RADIUS, slop)) return { type: 'ball' };
  const [index] = map.terrain
    .map((_, i) => i)
    .filter((i) => covers(map.terrain[i], point, slop / 2))
    .sort((a, b) => areaOf(map.terrain[a]) - areaOf(map.terrain[b]));
  return index === undefined ? null : { type: 'item', index };
}

function drawGrid(ctx, { width, height }, zoom) {
  for (let x = GRID_STEP; x < width; x += GRID_STEP) line(ctx, x, 0, x, height, '#ffffff14', 1 / zoom);
  for (let y = GRID_STEP; y < height; y += GRID_STEP) line(ctx, 0, y, width, y, '#ffffff14', 1 / zoom);
}

function drawSelection(ctx, item, zoom) {
  ctx.save();
  ctx.translate(item.x, item.y);
  ctx.rotate(((item.angle ?? 0) * Math.PI) / 180);
  ctx.setLineDash([8 / zoom, 5 / zoom]);
  const gap = 4 / zoom;
  if (item.r) {
    ring(ctx, 0, 0, item.r + gap, ACCENT, 2 / zoom);
  } else {
    ctx.lineWidth = 2 / zoom;
    ctx.strokeStyle = ACCENT;
    ctx.strokeRect(-item.halfX - gap, -item.halfY - gap, 2 * (item.halfX + gap), 2 * (item.halfY + gap));
  }
  ctx.restore();
}

function drawHandle(ctx, { x, y }, zoom, fill) {
  circle(ctx, x, y, HANDLE_RADIUS / zoom, fill);
  ring(ctx, x, y, HANDLE_RADIUS / zoom, '#090909', 2 / zoom);
}

/** 参考小球：与对战中的球一样大，只用来比对尺寸。 */
function drawReferenceBall(ctx, { x, y }, zoom) {
  circle(ctx, x, y, BALL_RADIUS, 'rgba(255, 255, 255, 0.82)');
  ring(ctx, x, y, BALL_RADIUS, '#090909', 1.5 / zoom);
}

/** 清空画布并换到场地坐标。 */
function applyView(ctx, { zoom, left, top }, ratio) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(zoom * ratio, 0, 0, zoom * ratio, left * ratio, top * ratio);
}

/** 点击或收笔时离目标多近算碰到（场地坐标）。 */
export const reachOf = ({ zoom }) => TOUCH_SLOP / zoom;

/** 手绘边框时的画面：原来的边框与地形变淡作参照，亮线是画好的部分。 */
export function drawSketch(ctx, { map, ball, sketch }, { view, ratio }) {
  const { zoom } = view;
  applyView(ctx, view, ratio);
  drawGrid(ctx, map, zoom);
  ctx.save();
  ctx.globalAlpha = 0.3;
  drawTerrain(ctx, resolveArena({ customMap: map }).terrain);
  drawOutline(ctx, customOutline(map), 1 / zoom);
  ctx.restore();
  drawReferenceBall(ctx, ball, zoom);
  if (sketch.isEmpty) return;

  const { path, start, end, bendHandle, isClosed } = sketch;
  ctx.beginPath();
  path.forEach(({ x, y }, i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4 / zoom;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  if (!isClosed) {
    ring(ctx, start.x, start.y, TOUCH_SLOP / zoom, ACCENT, 1.5 / zoom);
    if (end !== start) drawHandle(ctx, end, zoom, '#4be3c1');
  }
  drawHandle(ctx, start, zoom, ACCENT);
  if (bendHandle) drawHandle(ctx, bendHandle, zoom, '#ffffff');
}

/** @param {{ view: object, ratio: number, problem: { x?: number, y?: number } | null }} options ratio 为设备像素比 */
export function drawWorkshop(ctx, { map, item, ball }, { view, ratio, problem }) {
  const { zoom } = view;
  applyView(ctx, view, ratio);
  const outline = customOutline(map);
  ctx.save();
  clipToOutline(ctx, outline);
  ctx.fillStyle = '#000000';
  ctx.fill();
  drawGrid(ctx, map, zoom);
  drawTerrain(ctx, resolveArena({ customMap: map }).terrain);
  drawOutline(ctx, outline, 3 / zoom);
  ctx.restore();
  drawReferenceBall(ctx, ball, zoom);

  if (problem?.x !== undefined) {
    ring(ctx, problem.x, problem.y, 22 / zoom, DANGER, 4 / zoom);
    circle(ctx, problem.x, problem.y, 5 / zoom, DANGER);
  }
  for (const i of cornerHandles(map)) drawHandle(ctx, map.corners[i], zoom, ACCENT);
  if (item) {
    drawSelection(ctx, item, zoom);
    for (const handle of sizeHandles(item)) drawHandle(ctx, handle, zoom, '#ffffff');
  }
}
