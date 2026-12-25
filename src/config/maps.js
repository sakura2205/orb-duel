// 地图目录：场地上的地形布置。坐标与半径全部是比例值，任何场地尺寸都能套用。
// 约定以横屏书写：x 沿长边、y 沿短边，圆形半径 r 取短边的比例；竖屏由 resolveTerrain 转置。
// - pillar / bumper：圆形障碍；wall：细长障碍，half 为沿 axis 方向的半长比例。
// - ice / swamp / lava：圆形地面，球从上面经过时生效；belt：矩形传送带，dir 为输送方向。
// 地形只作用于小球，技能弹体从上方飞过。

export const DEFAULT_MAP_KEY = 'classic';

/** 断墙的半厚（逻辑像素），不随场地缩放。 */
const WALL_HALF_THICKNESS = 10;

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
    description: '五根石柱挡路，撞上会像撞墙一样弹开。',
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
    description: '四面断墙围成风车，路线总被打断。',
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
    description: '冰面上移动加快 30%，中间立着两根石柱。',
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
    description: '泥潭里移动减慢 40%，容易被堵住。',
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
    description: '停在熔岩里每 0.5 秒扣 3 点生命，护盾可以抵挡。',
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
    description: '撞上弹簧柱会加速弹飞，弹出方向随机偏转。',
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
    description: '上下两条传送带方向相反，会把经过的球带走。',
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
].map((map) => Object.freeze({ ...map, terrain: Object.freeze(map.terrain.map(Object.freeze)) })));

export const MAP_BY_KEY = Object.freeze(
  Object.fromEntries(MAP_CATALOG.map((map) => [map.key, map])),
);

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
