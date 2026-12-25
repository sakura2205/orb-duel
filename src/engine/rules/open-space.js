// 场地空间检查：哪些位置放得下球、彼此是否走得通。拥挤场地的出生点与自制地图的合理性检查共用。
import { BALL_RADIUS, MAX_SEATS } from '../../config/constants.js';
import { isInside } from './arena.js';
import { isBlocked, isClear, isOnPortal } from './terrain.js';

const CELL = 8;
/** 两个出生点的最小间距，略大于一颗球的直径。 */
export const SPOT_GAP = 2.3 * BALL_RADIUS;
/** 不超过这个格数的封闭小角落视为取样误差。 */
const POCKET_CELLS_MIN = 3;

/** 把放得下球心的网格点按走得通的区域分组；带传送门的区域互相走得通。 */
function findRegions({ width, height, terrain, edges }) {
  const cols = Math.floor((width - 2 * BALL_RADIUS) / CELL) + 1;
  const rows = Math.floor((height - 2 * BALL_RADIUS) / CELL) + 1;
  const open = new Uint8Array(cols * rows);
  const portalCells = [];
  const pointAt = (cell) => ({ x: BALL_RADIUS + (cell % cols) * CELL, y: BALL_RADIUS + Math.floor(cell / cols) * CELL });
  for (let cell = 0; cell < open.length; cell++) {
    const { x, y } = pointAt(cell);
    if (!isInside(edges, x, y, BALL_RADIUS) || isBlocked(terrain, x, y)) continue;
    open[cell] = 1;
    if (isOnPortal(terrain, x, y)) portalCells.push(cell);
  }

  const portalSet = new Set(portalCells);
  let portalsLinked = false;
  const regions = [];
  for (let start = 0; start < open.length; start++) {
    if (!open[start]) continue;
    const region = [start];
    open[start] = 0;
    const visit = (cell) => {
      if (!open[cell]) return;
      open[cell] = 0;
      region.push(cell);
    };
    for (let i = 0; i < region.length; i++) {
      const cell = region[i];
      const col = cell % cols;
      if (col > 0) visit(cell - 1);
      if (col < cols - 1) visit(cell + 1);
      if (cell >= cols) visit(cell - cols);
      if (cell < open.length - cols) visit(cell + cols);
      if (!portalsLinked && portalSet.has(cell)) {
        portalsLinked = true;
        portalCells.forEach(visit);
      }
    }
    regions.push(region.map(pointAt));
  }
  return regions.sort((a, b) => b.length - a.length);
}

function pickSpots(region, terrain) {
  const spots = [];
  for (const { x, y } of region) {
    if (isClear(terrain, x, y, BALL_RADIUS)
      && spots.every((spot) => Math.hypot(spot.x - x, spot.y - y) >= SPOT_GAP)) spots.push({ x, y });
  }
  return spots;
}

/** 最大一片空地里互不重叠的球位。 */
export function openSpots(arena) {
  const [region = []] = findRegions(arena);
  return pickSpots(region, arena.terrain);
}

/** 检查场地能不能正常开打；有问题时返回说明，与位置有关的附带坐标。 */
export function inspectArena(arena) {
  if (arena.terrain.filter((item) => item.kind === 'portal').length === 1) {
    return { message: '传送门至少要放两个，球才有地方出来。' };
  }
  const [region = [], ...pockets] = findRegions(arena);
  if (pickSpots(region, arena.terrain).length < MAX_SEATS) {
    return { message: `空地太小，放不下 ${MAX_SEATS} 颗球。` };
  }
  const [pocket = []] = pockets;
  if (pocket.length < POCKET_CELLS_MIN) return null;
  return { message: '标出的位置被围死了，球进去就出不来。', ...pocket[Math.floor(pocket.length / 2)] };
}
