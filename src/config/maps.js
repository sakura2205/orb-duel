// 地图目录：场地上的地形布置。坐标与半径全部是比例值，任何场地尺寸都能套用。
// 约定以横屏书写：x 沿长边、y 沿短边，圆形半径 r 取短边的比例；竖屏由 resolveTerrain 转置。
// - pillar / bumper：圆形障碍；wall：细长障碍，half 为沿 axis 方向的半长比例。
// - ice / swamp / lava：圆形地面，球从上面经过时生效；belt：矩形传送带，dir 为输送方向。
// 地形只作用于小球，技能弹体从上方飞过。
// 非矩形地图另有 shape（轮廓）与 aspect（高 ÷ 宽）：外形固定，只能整体调整大小。

export const DEFAULT_MAP_KEY = 'classic';

/** 非矩形地图的宽度范围；再小就容不下 8 颗球。 */
export const SHAPED_SIZE_MIN = 600;
export const SHAPED_SIZE_DEFAULT = 800;

/** 圆形用正多边形逼近，边数足够多时肉眼看不出棱角。 */
const CIRCLE_SIDES = 48;

/** 凸轮廓的顶点，占外接矩形宽高的比例，按屏幕坐标顺时针书写。 */
const SHAPES = Object.freeze({
  circle: Array.from({ length: CIRCLE_SIDES }, (_, i) => {
    const angle = (i * 2 * Math.PI) / CIRCLE_SIDES;
    return [0.5 + 0.5 * Math.cos(angle), 0.5 + 0.5 * Math.sin(angle)];
  }),
  hexagon: [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]],
  diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
  triangle: [[0.5, 0], [1, 1], [0, 1]],
});

/** 断墙的半厚（逻辑像素），不随场地缩放。 */
const WALL_HALF_THICKNESS = 10;

/** 地形种类的名称与效果说明；数值以 engine/rules/terrain.js 的结算为准。 */
export const TERRAIN_CATALOG = Object.freeze([
  { kind: 'pillar', name: '石柱', description: '撞上就弹开，算一次撞墙，能触发撞墙技能。' },
  { kind: 'wall', name: '断墙', description: '撞上就弹开，算一次撞墙，能触发撞墙技能。' },
  { kind: 'bumper', name: '弹簧柱', description: '撞上会加速弹飞，方向随机偏转，也算一次撞墙。' },
  { kind: 'ice', name: '冰面', description: '在上面移动加快 30%。' },
  { kind: 'swamp', name: '泥潭', description: '在里面移动减慢 40%。' },
  { kind: 'lava', name: '熔岩', description: '停在里面每 0.5 秒受 3 点伤害，护盾可以抵挡。' },
  { kind: 'belt', name: '传送带', description: '把上面的球往箭头方向带。' },
].map(Object.freeze));

export const TERRAIN_NOTE = '技能弹体从地形上方飞过，虚化或潜水中的球不受地形影响。';

export const MAP_CATALOG = Object.freeze([
  {
    key: 'classic',
    name: '经典',
    description: '没有任何地形的空场。',
    terrain: [],
  },
  {
    key: 'pillars',
    name: '石柱阵',
    description: '中央一根大石柱，四角各一根小石柱，撞墙次数大增。',
    terrain: [
      { kind: 'pillar', x: 0.5, y: 0.5, r: 0.085 },
      { kind: 'pillar', x: 0.24, y: 0.29, r: 0.055 },
      { kind: 'pillar', x: 0.76, y: 0.29, r: 0.055 },
      { kind: 'pillar', x: 0.24, y: 0.71, r: 0.055 },
      { kind: 'pillar', x: 0.76, y: 0.71, r: 0.055 },
    ],
  },
  {
    key: 'maze',
    name: '断墙',
    description: '四面断墙围成风车，路线总被打断，直线冲锋很难。',
    terrain: [
      { kind: 'wall', x: 0.3, y: 0.38, axis: 'y', half: 0.14 },
      { kind: 'wall', x: 0.62, y: 0.27, axis: 'x', half: 0.1 },
      { kind: 'wall', x: 0.7, y: 0.62, axis: 'y', half: 0.14 },
      { kind: 'wall', x: 0.38, y: 0.73, axis: 'x', half: 0.1 },
    ],
  },
  {
    key: 'ice',
    name: '冰原',
    description: '左右两大片冰面，中间立着两根石柱，全场节奏更快。',
    terrain: [
      { kind: 'ice', x: 0.24, y: 0.5, r: 0.32 },
      { kind: 'ice', x: 0.76, y: 0.5, r: 0.32 },
      { kind: 'pillar', x: 0.5, y: 0.26, r: 0.055 },
      { kind: 'pillar', x: 0.5, y: 0.74, r: 0.055 },
    ],
  },
  {
    key: 'swamp',
    name: '沼泽',
    description: '三片泥潭和一根石柱，陷进泥潭的球更难躲开技能。',
    terrain: [
      { kind: 'swamp', x: 0.22, y: 0.34, r: 0.22 },
      { kind: 'swamp', x: 0.74, y: 0.68, r: 0.25 },
      { kind: 'swamp', x: 0.6, y: 0.2, r: 0.12 },
      { kind: 'pillar', x: 0.47, y: 0.55, r: 0.06 },
    ],
  },
  {
    key: 'volcano',
    name: '熔岩',
    description: '中央一大片熔岩，两角各一小片，停留越久伤得越重。',
    terrain: [
      { kind: 'lava', x: 0.5, y: 0.5, r: 0.17 },
      { kind: 'lava', x: 0.18, y: 0.76, r: 0.12 },
      { kind: 'lava', x: 0.82, y: 0.24, r: 0.12 },
      { kind: 'pillar', x: 0.26, y: 0.3, r: 0.055 },
      { kind: 'pillar', x: 0.74, y: 0.7, r: 0.055 },
    ],
  },
  {
    key: 'pinball',
    name: '弹珠台',
    description: '四根弹簧柱围成菱形，球会被弹来弹去，去向难料。',
    terrain: [
      { kind: 'bumper', x: 0.5, y: 0.26, r: 0.065 },
      { kind: 'bumper', x: 0.5, y: 0.74, r: 0.065 },
      { kind: 'bumper', x: 0.26, y: 0.5, r: 0.065 },
      { kind: 'bumper', x: 0.74, y: 0.5, r: 0.065 },
    ],
  },
  {
    key: 'factory',
    name: '传送带',
    description: '上下两条传送带方向相反，中间隔着一道断墙。',
    terrain: [
      { kind: 'belt', x: 0.5, y: 0.2, halfX: 0.38, halfY: 0.11, dir: 1 },
      { kind: 'belt', x: 0.5, y: 0.8, halfX: 0.38, halfY: 0.11, dir: -1 },
      { kind: 'wall', x: 0.5, y: 0.5, axis: 'x', half: 0.16 },
    ],
  },
  {
    key: 'chaos',
    name: '混沌',
    description: '冰面、泥潭、熔岩、弹簧柱和石柱各来一份。',
    terrain: [
      { kind: 'ice', x: 0.24, y: 0.3, r: 0.22 },
      { kind: 'lava', x: 0.76, y: 0.27, r: 0.13 },
      { kind: 'swamp', x: 0.24, y: 0.74, r: 0.19 },
      { kind: 'bumper', x: 0.5, y: 0.5, r: 0.07 },
      { kind: 'pillar', x: 0.76, y: 0.72, r: 0.055 },
    ],
  },
  {
    key: 'circle',
    name: '圆形',
    description: '没有角落的圆形空场，反弹角度处处不同。',
    shape: 'circle',
    aspect: 1,
    terrain: [],
  },
  {
    key: 'ring',
    name: '圆环',
    description: '圆形场地中央立着巨大的石柱，只能绕着它追逐。',
    shape: 'circle',
    aspect: 1,
    terrain: [{ kind: 'pillar', x: 0.5, y: 0.5, r: 0.17 }],
  },
  {
    key: 'hexagon',
    name: '六边形',
    description: '六边形场地，中央一片冰面，左右各一根石柱。',
    shape: 'hexagon',
    aspect: 0.866,
    terrain: [
      { kind: 'ice', x: 0.5, y: 0.5, r: 0.17 },
      { kind: 'pillar', x: 0.26, y: 0.5, r: 0.05 },
      { kind: 'pillar', x: 0.74, y: 0.5, r: 0.05 },
    ],
  },
  {
    key: 'diamond',
    name: '菱形',
    description: '菱形场地，四面都是斜墙，中央的弹簧柱把球弹向四角。',
    shape: 'diamond',
    aspect: 0.8,
    terrain: [{ kind: 'bumper', x: 0.5, y: 0.5, r: 0.06 }],
  },
  {
    key: 'triangle',
    name: '三角形',
    description: '上窄下宽的三角形空场，被逼进尖角就很难脱身。',
    shape: 'triangle',
    aspect: 0.866,
    terrain: [],
  },
].map((map) => Object.freeze({ ...map, terrain: Object.freeze(map.terrain.map(Object.freeze)) })));

export const MAP_BY_KEY = Object.freeze(
  Object.fromEntries(MAP_CATALOG.map((map) => [map.key, map])),
);

/** 非矩形地图在给定宽度下的场地尺寸，高度取整到 10。 */
export function shapedArenaSize(map, width) {
  return { width, height: Math.round((width * map.aspect) / 10) * 10 };
}

/** 场地轮廓的顶点（逻辑像素）；矩形场地返回空数组。 */
export function resolveOutline(mapKey, width, height) {
  const { shape } = MAP_BY_KEY[mapKey];
  return shape ? SHAPES[shape].map(([x, y]) => ({ x: x * width, y: y * height })) : [];
}

/**
 * 把地图换算成指定场地上的地形列表（逻辑像素）。
 * 圆形为 { kind, x, y, r }，矩形为 { kind, x, y, halfX, halfY }，传送带另带单位方向 dirX / dirY。
 */
export function resolveTerrain(mapKey, width, height) {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const placed = MAP_BY_KEY[mapKey].terrain.map((item) => {
    const base = { kind: item.kind, x: item.x * long, y: item.y * short };
    if (item.r) return { ...base, r: item.r * short };
    if (item.kind === 'wall') {
      return item.axis === 'x'
        ? { ...base, halfX: item.half * long, halfY: WALL_HALF_THICKNESS }
        : { ...base, halfX: WALL_HALF_THICKNESS, halfY: item.half * short };
    }
    return { ...base, halfX: item.halfX * long, halfY: item.halfY * short, dirX: item.dir, dirY: 0 };
  });
  return height > width ? placed.map(transpose) : placed;
}

function transpose(item) {
  const turned = { ...item, x: item.y, y: item.x };
  if (item.r) return turned;
  Object.assign(turned, { halfX: item.halfY, halfY: item.halfX });
  if (item.dirX) Object.assign(turned, { dirX: 0, dirY: item.dirX });
  return turned;
}
