// 自制地图：地图工坊产出的纯数据，坐标与尺寸全部是逻辑像素，对局按原尺寸使用。
// { name, shape, width, height, corners, terrain }
// - corners：顺时针顶点 { x, y }，可以往里凹，不能自相交；圆形没有顶点，为空数组。
//   shape 为 free 时是手绘边框，顶点数量不固定。
// - terrain：圆形地形 { kind, x, y, r }；断墙与传送带 { kind, x, y, halfX, halfY, angle }，
//   halfX 沿自身长度方向，angle 是顺时针转过的角度（度），传送带朝这个方向输送。
import { ARENA_SIZE_MAX, ARENA_SIZE_MIN, ARENA_SIZE_STEP } from './constants.js';
import { DEFAULT_MAP_KEY, MAP_BY_KEY, resolveOutline, resolveTerrain } from './maps.js';
import { isOutlineValid } from './outline.js';
import { FREE_SHAPE, SHAPE_BY_KEY, shapePoints } from './shapes.js';

export const CUSTOM_MAP_KEY = 'custom';
export const CUSTOM_NAME_MAX = 12;
export const CUSTOM_TERRAIN_MAX = 40;
/** 手绘边框的顶点上限。 */
export const FREE_CORNERS_MAX = 160;
/** 坐标比对的误差容限。 */
const TOLERANCE = 0.01;

/** 各种地形可调的尺寸：[最小, 最大, 默认]，均为半径或半长。 */
export const TERRAIN_LIMITS = Object.freeze({
  pillar: { r: [16, 260, 40] },
  wall: { halfX: [20, 500, 80], halfY: [6, 80, 10] },
  bumper: { r: [20, 120, 34] },
  ice: { r: [30, 500, 100] },
  swamp: { r: [30, 500, 90] },
  lava: { r: [30, 300, 70] },
  belt: { halfX: [40, 750, 140], halfY: [20, 300, 45] },
  portal: { r: [24, 80, 36] },
});

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const within = (value, min, max) => isNumber(value) && value >= min - TOLERANCE && value <= max + TOLERANCE;

function terrainErrors(item, { width, height }, index) {
  const limits = TERRAIN_LIMITS[item?.kind];
  if (!limits) return [`terrain[${index}] has unknown kind`];
  const errors = [];
  if (!within(item.x, 0, width) || !within(item.y, 0, height)) errors.push(`terrain[${index}] is outside the arena`);
  for (const [field, [min, max]] of Object.entries(limits)) {
    if (!within(item[field], min, max)) errors.push(`terrain[${index}].${field} must be within ${min}..${max}`);
  }
  if (limits.halfX && !within(item.angle, 0, 360)) errors.push(`terrain[${index}].angle must be within 0..360`);
  return errors;
}

/** 校验自制地图的数据；返回违规描述数组，空数组表示通过。 */
export function validateCustomMap(map) {
  if (map == null || typeof map !== 'object') return ['custom map must be an object'];
  const { name, shape, width, height, corners, terrain } = map;
  if (shape !== FREE_SHAPE && !SHAPE_BY_KEY[shape]) return ['custom map has unknown shape'];
  if (!Array.isArray(corners) || !Array.isArray(terrain)) return ['custom map needs corners and terrain arrays'];
  const errors = [];
  if (typeof name !== 'string' || !name || name.length > CUSTOM_NAME_MAX) {
    errors.push(`custom map name must have 1..${CUSTOM_NAME_MAX} characters`);
  }
  for (const size of [width, height]) {
    if (!within(size, ARENA_SIZE_MIN, ARENA_SIZE_MAX) || size % ARENA_SIZE_STEP) errors.push('custom map size is invalid');
  }
  const count = shape === 'circle' ? 0 : SHAPE_BY_KEY[shape]?.points.length;
  const counted = shape === FREE_SHAPE ? corners.length <= FREE_CORNERS_MAX : corners.length === count;
  const placed = corners.every((corner) => within(corner?.x, 0, width) && within(corner?.y, 0, height));
  if (!counted || !placed || (count !== 0 && !isOutlineValid(corners))) {
    errors.push('custom map corners must form a simple outline inside the arena');
  }
  if (terrain.length > CUSTOM_TERRAIN_MAX) errors.push(`custom map allows at most ${CUSTOM_TERRAIN_MAX} terrain items`);
  terrain.forEach((item, index) => errors.push(...terrainErrors(item, map, index)));
  return errors;
}

/** 指定边框与尺寸的顶点；圆形没有可拉动的顶点。 */
export function defaultCorners(shape, width, height) {
  return shape === 'circle' ? [] : shapePoints(shape, width, height);
}

/** 自制地图的轮廓顶点；圆形由边框换算。 */
export function customOutline({ shape, width, height, corners }) {
  return shape === 'circle' ? shapePoints(shape, width, height) : corners;
}

function isFullBox({ shape, width, height, corners }) {
  return shape === 'rect' && defaultCorners(shape, width, height).every((point, i) =>
    Math.abs(point.x - corners[i].x) < TOLERANCE && Math.abs(point.y - corners[i].y) < TOLERANCE);
}

function placeCustom(item) {
  if (item.r) return item;
  const angle = (item.angle * Math.PI) / 180;
  return { ...item, angle, ...(item.kind === 'belt' && { dirX: Math.cos(angle), dirY: Math.sin(angle) }) };
}

/**
 * 一局所用地图的地形与轮廓（逻辑像素）；完整矩形的轮廓为空数组。
 * @param {{ mapKey?: string, customMap?: object | null, width: number, height: number }} arena
 */
export function resolveArena({ mapKey = DEFAULT_MAP_KEY, customMap = null, width, height }) {
  if (customMap) {
    return {
      terrain: customMap.terrain.map(placeCustom),
      outline: isFullBox(customMap) ? [] : customOutline(customMap),
    };
  }
  return { terrain: resolveTerrain(mapKey, width, height), outline: resolveOutline(mapKey, width, height) };
}

/** 一局所用地图的名称、介绍与地形，用于展示。 */
export function mapOf({ mapKey = DEFAULT_MAP_KEY, customMap = null }) {
  return customMap ? { ...customMap, description: '自制地图。' } : MAP_BY_KEY[mapKey];
}

/** 把自带地图按当前尺寸换算成自制地图，作为工坊的起点。 */
export function customizeMap({ mapKey, width, height }) {
  const { name, shape = 'rect' } = MAP_BY_KEY[mapKey];
  return {
    name: `${name}改`,
    shape,
    width,
    height,
    corners: defaultCorners(shape, width, height),
    terrain: resolveTerrain(mapKey, width, height).map(({ kind, x, y, r, halfX, halfY, dirX, dirY }) => {
      if (r) return { kind, x, y, r };
      const upright = kind === 'belt' ? dirX === 0 : halfY > halfX;
      const angle = kind === 'belt' ? (Math.atan2(dirY, dirX) * 180) / Math.PI : upright ? 90 : 0;
      return upright
        ? { kind, x, y, halfX: halfY, halfY: halfX, angle: (angle + 360) % 360 }
        : { kind, x, y, halfX, halfY, angle: (angle + 360) % 360 };
    }),
  };
}
