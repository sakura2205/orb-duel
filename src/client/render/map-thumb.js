// 地图缩略图：把一张地图按比例缩放、居中画进画布。
import { resolveArena } from '../../config/custom-map.js';
import { shapePoints } from '../../config/shapes.js';
import { clipToOutline, drawOutline, drawRandomMapSign, drawTerrain } from './terrain.js';

const PADDING = 4;
const BORDER = 2;

/** @param {{ width: number, height: number, mapKey?: string, customMap?: object } | null} arena null 表示随机地图 */
export function drawMapThumb(canvas, arena) {
  const ctx = canvas?.getContext?.('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!arena) {
    drawRandomMapSign(ctx, canvas.width / 2, canvas.height / 2, canvas.height * 0.24);
    return;
  }
  const { width, height } = arena;
  const scale = Math.min((canvas.width - 2 * PADDING) / width, (canvas.height - 2 * PADDING) / height);
  const { terrain, outline } = resolveArena(arena);
  const border = outline.length ? outline : shapePoints('rect', width, height);
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, (canvas.width - width * scale) / 2, (canvas.height - height * scale) / 2);
  clipToOutline(ctx, border);
  drawTerrain(ctx, terrain);
  drawOutline(ctx, border, BORDER / scale);
  ctx.restore();
}
