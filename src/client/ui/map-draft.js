// 工坊里正在编辑的地图：全部编辑操作与撤销，不涉及界面。
import { ARENA_SIZE_MAX, ARENA_SIZE_MIN, ARENA_SIZE_STEP } from '../../config/constants.js';
import {
  CUSTOM_TERRAIN_MAX,
  TERRAIN_LIMITS,
  customOutline,
  defaultCorners,
} from '../../config/custom-map.js';
import { isInsideOutline, isOutlineValid, nearestOnOutline } from '../../config/outline.js';
import { FREE_SHAPE } from '../../config/shapes.js';

const HISTORY_LIMIT = 60;
const COPY_OFFSET = 40;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const snap = (value) =>
  clamp(Math.round(value / ARENA_SIZE_STEP) * ARENA_SIZE_STEP, ARENA_SIZE_MIN, ARENA_SIZE_MAX);

/** 顶点的外接矩形。 */
function boundsOf(corners) {
  const xs = corners.map((corner) => corner.x);
  const ys = corners.map((corner) => corner.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

/** 整张地图平移并缩放到新的宽高；地形只移动位置，大小不变。 */
function fitTo(map, { left, top, width, height }, nextWidth, nextHeight) {
  const place = (item) => ({
    ...item,
    x: ((item.x - left) * nextWidth) / width,
    y: ((item.y - top) * nextHeight) / height,
  });
  return {
    ...map, width: nextWidth, height: nextHeight, corners: map.corners.map(place), terrain: map.terrain.map(place),
  };
}

/** 边框变化后落到场外的地形，收回到最近的边上。 */
function pullInside(map) {
  const outline = customOutline(map);
  const terrain = map.terrain.map((item) => {
    if (isInsideOutline(outline, item.x, item.y)) return item;
    return { ...item, ...nearestOnOutline(outline, item.x, item.y) };
  });
  return { ...map, terrain };
}

export class MapDraft {
  constructor(map) {
    this.map = structuredClone(map);
    this.selected = null;
    this.history = [];
    this.committed = JSON.stringify(this.map);
  }

  get item() {
    return this.map.terrain[this.selected] ?? null;
  }

  /** 一次操作结束时记入撤销历史；没有变化返回 false。 */
  commit() {
    const current = JSON.stringify(this.map);
    if (current === this.committed) return false;
    this.history.push(this.committed);
    if (this.history.length > HISTORY_LIMIT) this.history.shift();
    this.committed = current;
    return true;
  }

  undo() {
    if (!this.history.length) return false;
    this.committed = this.history.pop();
    this.map = JSON.parse(this.committed);
    this.selected = null;
    return true;
  }

  rename(name) {
    this.map.name = name;
  }

  /** 换边框，角的位置恢复默认。 */
  setShape(shape) {
    const { width, height } = this.map;
    const next = { ...this.map, shape, corners: defaultCorners(shape, width, height) };
    this.map = pullInside(next);
    // 又窄又长的场地套上尖角边框会太挤，改成等宽等高。
    if (next.corners.length && !isOutlineValid(next.corners)) {
      const side = Math.max(width, height);
      this.map = fitTo(this.map, { left: 0, top: 0, width, height }, side, side);
    }
  }

  /** 换成手绘的边框：太小或太大时等比缩放到允许的范围。 */
  setOutline(corners) {
    const bounds = boundsOf(corners);
    const { width, height } = bounds;
    const grown = Math.max(1, ARENA_SIZE_MIN / Math.min(width, height));
    const scale = Math.min(grown, ARENA_SIZE_MAX / Math.max(width, height));
    const next = fitTo({ ...this.map, shape: FREE_SHAPE, corners }, bounds, snap(width * scale), snap(height * scale));
    if (!isOutlineValid(next.corners)) return false;
    this.map = pullInside(next);
    return true;
  }

  /** 调整宽高；会让某个角过尖时保持原样并返回 false。 */
  resize(width, height) {
    const next = fitTo(this.map, { left: 0, top: 0, ...this.#size() }, snap(width), snap(height));
    if (next.corners.length && !isOutlineValid(next.corners)) return false;
    this.map = next;
    return true;
  }

  /** 拉动一个角；会让边框交叉、过尖或超出尺寸范围时保持原样并返回 false。 */
  moveCorner(index, x, y) {
    const corners = this.map.corners.map((corner, i) => (i === index ? { x, y } : corner));
    const { width, height } = boundsOf(corners);
    const fits = [width, height].every((size) => size >= ARENA_SIZE_MIN && size <= ARENA_SIZE_MAX);
    if (!fits || !isOutlineValid(corners)) return false;
    this.map = { ...this.map, corners };
    return true;
  }

  /** 拉完角以后，让场地尺寸重新贴合边框。 */
  settleCorners() {
    if (!this.map.corners.length) return;
    const bounds = boundsOf(this.map.corners);
    const next = fitTo(this.map, bounds, snap(bounds.width), snap(bounds.height));
    this.map = isOutlineValid(next.corners) ? pullInside(next) : JSON.parse(this.committed);
  }

  /** 在场内放一块默认大小的地形并选中；场外或数量已满返回 false。 */
  add(kind, x, y) {
    if (this.map.terrain.length >= CUSTOM_TERRAIN_MAX || !this.#contains(x, y)) return false;
    const limits = TERRAIN_LIMITS[kind];
    const sizes = Object.fromEntries(Object.entries(limits).map(([field, [, , initial]]) => [field, initial]));
    this.#insert({ kind, x: Math.round(x), y: Math.round(y), ...sizes, ...(limits.halfX && { angle: 0 }) });
    return true;
  }

  /** 在旁边复制一块选中的地形。 */
  duplicate() {
    const { item } = this;
    if (!item || this.map.terrain.length >= CUSTOM_TERRAIN_MAX) return false;
    this.#insert({ ...item });
    for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      if (!this.#contains(item.x + dx * COPY_OFFSET, item.y + dy * COPY_OFFSET)) continue;
      this.moveItem(item.x + dx * COPY_OFFSET, item.y + dy * COPY_OFFSET);
      break;
    }
    return true;
  }

  remove() {
    if (!this.item) return false;
    this.map.terrain = this.map.terrain.filter((_, index) => index !== this.selected);
    this.selected = null;
    return true;
  }

  /** 移动选中的地形；中心不能离开场地，碰到边时沿着边滑动。 */
  moveItem(x, y) {
    const { item } = this;
    if (!item) return;
    const spot = [[x, y], [x, item.y], [item.x, y]].find(([px, py]) => this.#contains(px, py));
    if (spot) this.#patch({ x: Math.round(spot[0]), y: Math.round(spot[1]) });
  }

  /** 修改选中地形的尺寸或方向，超出范围时取边界值。 */
  setField(field, value) {
    if (!this.item) return;
    if (field === 'angle') {
      this.#patch({ angle: ((Math.round(value) % 360) + 360) % 360 });
      return;
    }
    const [min, max] = TERRAIN_LIMITS[this.item.kind][field];
    this.#patch({ [field]: clamp(Math.round(value), min, max) });
  }

  #size() {
    return { width: this.map.width, height: this.map.height };
  }

  #contains(x, y) {
    return isInsideOutline(customOutline(this.map), x, y);
  }

  #insert(item) {
    this.map.terrain = [...this.map.terrain, item];
    this.selected = this.map.terrain.length - 1;
  }

  #patch(fields) {
    this.map.terrain = this.map.terrain.map((item, index) => (index === this.selected ? { ...item, ...fields } : item));
  }
}
