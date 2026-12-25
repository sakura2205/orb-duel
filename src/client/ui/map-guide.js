// 地图说明：地图介绍与各种地形的图例，地图页面和对战「?」弹窗共用。
import { TERRAIN_CATALOG, TERRAIN_NOTE } from '../../config/maps.js';
import { drawTerrain } from '../render/terrain.js';

const ICON_SIZE = 80;
const ICON_CENTER = ICON_SIZE / 2;

/** 图例图标用的单块地形样品。 */
const SAMPLE_SHAPE = {
  wall: { halfX: 32, halfY: 9 },
  belt: { halfX: 36, halfY: 24, dirX: 1, dirY: 0 },
};
const ROUND_SAMPLE = { r: 30 };

/** 单块地形的图标，图例与地图工坊的工具按钮共用。 */
export function drawTerrainIcon(canvas, kind) {
  const ctx = canvas?.getContext?.('2d');
  if (!ctx) return;
  drawTerrain(ctx, [{ kind, x: ICON_CENTER, y: ICON_CENTER, ...(SAMPLE_SHAPE[kind] ?? ROUND_SAMPLE) }]);
}

/**
 * @param {{ note: HTMLElement | null, legend: HTMLElement | null }} slots 介绍与图例的容器
 * @param {{ description: string, terrain: readonly { kind: string }[] }} map
 */
export function renderMapGuide({ note, legend }, map) {
  const present = new Set(map.terrain.map((item) => item.kind));
  const kinds = TERRAIN_CATALOG.filter((terrain) => present.has(terrain.kind));
  if (note) note.textContent = kinds.length ? `${map.description}${TERRAIN_NOTE}` : map.description;
  if (!legend) return;
  legend.innerHTML = kinds.map(({ name, description }) =>
    `<li><canvas width="${ICON_SIZE}" height="${ICON_SIZE}" aria-hidden="true"></canvas><span><b>${name}</b>${description}</span></li>`,
  ).join('');
  kinds.forEach(({ kind }, i) => {
    const icon = legend.children?.[i]?.firstChild;
    if (icon) drawTerrainIcon(icon, kind);
  });
}
