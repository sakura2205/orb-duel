// 随机落点：在场地里找一块避开边框、障碍、熔岩与传送门的空地。
import { isInside } from './arena.js';
import { isClear } from './terrain.js';

const ATTEMPTS = 12;
/** 物件数量以默认场地 1000×520 为准。 */
const STANDARD_AREA = 520000;
const SCALE_MIN = 0.6;
const SCALE_MAX = 2.5;

/** 该位置离边框至少 margin、离障碍至少 clearance。 */
export function isOpenSpot({ width, height, edges, terrain }, { x, y }, margin, clearance = margin) {
  return x >= margin && y >= margin && x <= width - margin && y <= height - margin
    && isClear(terrain, x, y, clearance) && isInside(edges, x, y, margin);
}

/** 离边框至少 margin、离障碍至少 clearance 的随机位置；连续找不到时返回 null。 */
export function randomSpot({ rng, state }, margin, clearance = margin) {
  for (let i = 0; i < ATTEMPTS; i++) {
    const spot = {
      x: margin + rng.next() * (state.width - 2 * margin),
      y: margin + rng.next() * (state.height - 2 * margin),
    };
    if (isOpenSpot(state, spot, margin, clearance)) return spot;
  }
  return null;
}

/** 按场地大小换算同时存在的物件数量，大场地不至于太稀疏。 */
export function scaledCount({ width, height }, count) {
  return Math.round(count * Math.min(SCALE_MAX, Math.max(SCALE_MIN, (width * height) / STANDARD_AREA)));
}
