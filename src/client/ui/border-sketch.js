// 手绘边框：一笔接一笔画出边框，可以是随手画的线、直线或圆弧，最后首尾接上成为一圈轮廓。
import { FREE_CORNERS_MAX } from '../../config/custom-map.js';
import {
  CORNER_ANGLE_MIN, areaOf, isOutlineValid, selfCrossing, turnAt,
} from '../../config/outline.js';

/** 太短的一笔视为点击，不留下线条。 */
const STROKE_MIN = 8;
/** 轮廓相邻顶点的最小间距。 */
const POINT_GAP = 8;
/** 简化手绘线时允许偏离原线的距离。 */
const DETAIL = 1.2;
const SMOOTH_REACH = 3;
/** 围出的面积太小就不算一张地图。 */
const AREA_MIN = 2500;
const CLEANUP_PASSES = 40;
/** 直线接近水平、垂直或 45° 时自动对正。 */
const STRAIGHTEN_STEP = Math.PI / 4;
const STRAIGHTEN_REACH = (3 * Math.PI) / 180;
/** 圆弧默认与最大的隆起高度，相对两端距离；0.5 是半圆。 */
const BEND_DEFAULT = 0.25;
const BEND_MAX = 1.5;
const ARC_STEP_MAX = Math.PI / 36;

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** 折线中间的点取前后几点的平均，去掉手抖。 */
function smooth(points) {
  return points.map((point, i) => {
    const reach = Math.min(SMOOTH_REACH, i, points.length - 1 - i);
    const near = points.slice(i - reach, i + reach + 1);
    return {
      x: near.reduce((sum, p) => sum + p.x, 0) / near.length,
      y: near.reduce((sum, p) => sum + p.y, 0) / near.length,
    };
  });
}

/** 去掉偏离不超过 tolerance 的中间点。 */
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const from = points[0];
  const to = points.at(-1);
  const length = distance(from, to);
  let farthest = 0;
  let split = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const off = length
      ? Math.abs((to.x - from.x) * (p.y - from.y) - (to.y - from.y) * (p.x - from.x)) / length
      : distance(p, from);
    if (off > farthest) {
      farthest = off;
      split = i;
    }
  }
  if (farthest <= tolerance) return [from, to];
  return [...simplify(points.slice(0, split + 1), tolerance), ...simplify(points.slice(split), tolerance).slice(1)];
}

function straighten(from, to) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const target = Math.round(angle / STRAIGHTEN_STEP) * STRAIGHTEN_STEP;
  if (Math.abs(angle - target) > STRAIGHTEN_REACH) return to;
  const length = distance(from, to);
  return { x: from.x + Math.cos(target) * length, y: from.y + Math.sin(target) * length };
}

/** 圆弧两端连线的中点与垂直方向。 */
function chordOf({ from, to }) {
  const length = distance(from, to) || 1;
  return {
    length,
    middle: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
    normal: { x: (to.y - from.y) / length, y: (from.x - to.x) / length },
  };
}

/** 圆弧隆起的最高点。 */
function peakOf(curve) {
  const { length, middle, normal } = chordOf(curve);
  const height = curve.bend * length;
  return { x: middle.x + normal.x * height, y: middle.y + normal.y * height };
}

/** 圆弧上均匀分布的点：全部落在同一个圆上。 */
function arcPoints(curve) {
  const { from, to, bend } = curve;
  const { length, normal } = chordOf(curve);
  const height = bend * length;
  if (Math.abs(height) < 1) return [from, to];
  const radius = (length ** 2 / 4 + height ** 2) / (2 * height);
  const peak = peakOf(curve);
  const center = { x: peak.x - normal.x * radius, y: peak.y - normal.y * radius };
  const sweep = 4 * Math.atan2(2 * height, length);
  const start = Math.atan2(from.y - center.y, from.x - center.x);
  const steps = Math.max(2, Math.ceil(Math.abs(sweep) / ARC_STEP_MAX));
  const arc = Array.from({ length: steps - 1 }, (_, i) => {
    const angle = start + (sweep * (i + 1)) / steps;
    return { x: center.x + Math.cos(angle) * Math.abs(radius), y: center.y + Math.sin(angle) * Math.abs(radius) };
  });
  return [from, ...arc, to];
}

/** 线条自己交叉时只留下较大的一圈，画过头的线头也由此去掉。 */
function untangle(loop) {
  let points = loop;
  for (let hit = selfCrossing(points); hit; hit = selfCrossing(points)) {
    const inner = [hit.point, ...points.slice(hit.i + 1, hit.j + 1)];
    const outer = [hit.point, ...points.slice(hit.j + 1), ...points.slice(0, hit.i + 1)];
    points = Math.abs(areaOf(inner)) > Math.abs(areaOf(outer)) ? inner : outer;
  }
  return points;
}

/** 去掉挤在一起的点。 */
function spread(points) {
  const kept = [];
  for (const point of points) {
    if (!kept.length || distance(point, kept.at(-1)) >= POINT_GAP) kept.push(point);
  }
  while (kept.length > 1 && distance(kept.at(-1), kept[0]) < POINT_GAP) kept.pop();
  return kept;
}

/** 去掉过尖的角。 */
function bluntSpikes(points) {
  return points.filter((point, i) =>
    Math.PI - Math.abs(turnAt(points.at(i - 1), point, points[(i + 1) % points.length])) >= CORNER_ANGLE_MIN);
}

/** 把首尾相接的线条整理成合法的顺时针轮廓；围不出一块场地时返回 null。 */
export function toOutline(path) {
  let points = path;
  let tolerance = 0;
  for (let pass = 0; pass < CLEANUP_PASSES; pass++) {
    points = untangle(spread(bluntSpikes(spread(points))));
    if (points.length < 3 || Math.abs(areaOf(points)) < AREA_MIN) return null;
    if (points.length > FREE_CORNERS_MAX) {
      tolerance += DETAIL;
      points = simplify([...points, points[0]], tolerance).slice(0, -1);
    }
    if (areaOf(points) < 0) points = [...points].reverse();
    if (points.length <= FREE_CORNERS_MAX && isOutlineValid(points)) return points;
  }
  return null;
}

export class BorderSketch {
  constructor() {
    /** 第一笔的起点。 */
    this.start = null;
    /** 画好的每一笔：{ points }，圆弧另有 { from, to, bend }，可以继续调弧度。 */
    this.strokes = [];
    /** 正在画的一笔。 */
    this.current = null;
  }

  /** 下一笔的起点。 */
  get end() {
    return this.strokes.at(-1)?.points.at(-1) ?? this.start;
  }

  get isEmpty() {
    return !this.start;
  }

  /** 首尾是否已经接上。 */
  get isClosed() {
    return this.strokes.length > 0 && distance(this.end, this.start) < 1;
  }

  /** 最后一笔是圆弧时，它的弧度拖动点。 */
  get bendHandle() {
    const last = this.strokes.at(-1);
    return last?.from ? peakOf(last) : null;
  }

  /** 从起点到目前为止的全部点。 */
  get path() {
    const strokes = this.current ? [...this.strokes, this.current] : this.strokes;
    return strokes.flatMap(({ points }, i) => (i ? points.slice(1) : points));
  }

  /** 起笔：第一笔从落点开始，之后都接着上一笔的末尾。 */
  begin(tool, point) {
    this.start ??= point;
    this.tool = tool;
    this.current = { points: [this.end] };
    this.extend(point);
  }

  extend(point) {
    const { current, tool } = this;
    const [from] = current.points;
    if (tool === 'pen') {
      if (distance(point, current.points.at(-1)) >= 2) current.points.push(point);
    } else if (tool === 'line') {
      current.points = [from, straighten(from, point)];
    } else {
      this.#curve(current, { from, to: point, bend: BEND_DEFAULT });
    }
  }

  /** 收笔：离起点不到 snap 的末端自动接上起点；太短的一笔丢弃并返回 false。 */
  finish(snap) {
    const { current, tool } = this;
    this.current = null;
    const from = current.points[0];
    let points = tool === 'pen' ? simplify(smooth(current.points), DETAIL) : current.points;
    const reach = Math.max(...points.map((point) => distance(point, from)));
    if (reach < STROKE_MIN) return false;
    const closes = distance(points.at(-1), this.start) <= snap && (this.strokes.length > 0 || reach > 2 * snap);
    if (closes) points = [...points.slice(0, -1), this.start];
    const stroke = { points };
    if (tool === 'curve') this.#curve(stroke, { from, to: points.at(-1), bend: BEND_DEFAULT });
    this.strokes.push(stroke);
    return true;
  }

  /** 把最后一段圆弧拉到经过指定高度。 */
  bendTo(point) {
    const curve = this.strokes.at(-1);
    const { length, middle, normal } = chordOf(curve);
    const height = (point.x - middle.x) * normal.x + (point.y - middle.y) * normal.y;
    this.#curve(curve, { bend: Math.min(BEND_MAX, Math.max(-BEND_MAX, height / length)) });
  }

  undo() {
    if (!this.strokes.pop()) this.start = null;
  }

  /** 首尾接上后的轮廓；围不出场地时返回 null。 */
  toOutline() {
    const { path } = this;
    return path.length > 2 ? toOutline(path) : null;
  }

  #curve(stroke, fields) {
    Object.assign(stroke, fields);
    stroke.points = arcPoints(stroke);
  }
}
