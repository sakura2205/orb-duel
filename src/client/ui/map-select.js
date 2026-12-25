// 地图选择：设置弹窗里的地图缩略图列表，另有「随机」每局换一张。
import { DEFAULT_ARENA_HEIGHT, DEFAULT_ARENA_WIDTH } from '../../config/constants.js';
import { DEFAULT_MAP_KEY, MAP_BY_KEY, MAP_CATALOG, resolveOutline, resolveTerrain } from '../../config/maps.js';
import { clipToOutline, drawOutline, drawRandomMapSign, drawTerrain } from '../render/terrain.js';
import { renderMapGuide } from './map-guide.js';

const RANDOM_MAP = Object.freeze({
  key: 'random',
  name: '随机',
  description: '每一局随机换一张地图（不含经典），下面的地形都可能出现。',
  terrain: MAP_CATALOG.flatMap((map) => map.terrain),
});
const CHOICES = [...MAP_CATALOG, RANDOM_MAP];
const THUMB_SCALE = 0.24;

function drawThumb(canvas, mapKey) {
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return;
  ctx.setTransform(THUMB_SCALE, 0, 0, THUMB_SCALE, 0, 0);
  if (mapKey === RANDOM_MAP.key) {
    drawRandomMapSign(ctx, DEFAULT_ARENA_WIDTH / 2, DEFAULT_ARENA_HEIGHT / 2, 120);
    return;
  }
  const { aspect } = MAP_BY_KEY[mapKey];
  const width = aspect ? DEFAULT_ARENA_HEIGHT / aspect : DEFAULT_ARENA_WIDTH;
  const outline = resolveOutline(mapKey, width, DEFAULT_ARENA_HEIGHT);
  ctx.translate((DEFAULT_ARENA_WIDTH - width) / 2, 0);
  clipToOutline(ctx, outline);
  drawTerrain(ctx, resolveTerrain(mapKey, width, DEFAULT_ARENA_HEIGHT));
  drawOutline(ctx, outline, 12);
}

export class MapSelect {
  /** @param {{ onSelect?: (choice: object) => void }} options onSelect 在选中地图变化时调用 */
  constructor({ root, random = Math.random, onSelect = () => {} }) {
    this.random = random;
    this.onSelect = onSelect;
    this.list = root?.getElementById?.('maps') ?? null;
    this.guide = {
      note: root?.getElementById?.('map-note') ?? null,
      legend: root?.getElementById?.('map-legend') ?? null,
    };
    this.shortcut = root?.getElementById?.('picker-settings') ?? null;
    this.#render();
    this.select(DEFAULT_MAP_KEY);
  }

  select(key) {
    this.selected = CHOICES.find((choice) => choice.key === key);
    for (const button of this.list?.children ?? []) {
      button.setAttribute('aria-pressed', String(button.dataset.map === key));
    }
    renderMapGuide(this.guide, this.selected);
    if (this.shortcut) this.shortcut.textContent = `地图：${this.selected.name} · 设置`;
    this.onSelect(this.selected);
  }

  /** 下一局使用的地图；选了「随机」时每次调用重新抽取，不会抽到经典空场。 */
  nextMapKey() {
    if (MAP_BY_KEY[this.selected.key]) return this.selected.key;
    const pool = MAP_CATALOG.filter((map) => map.key !== DEFAULT_MAP_KEY);
    return pool[Math.floor(this.random() * pool.length)].key;
  }

  destroy() {
    if (this.list) this.list.onclick = null;
  }

  #render() {
    if (!this.list) return;
    const width = DEFAULT_ARENA_WIDTH * THUMB_SCALE;
    const height = Math.round(DEFAULT_ARENA_HEIGHT * THUMB_SCALE);
    this.list.innerHTML = CHOICES.map(({ key, name }) =>
      `<button type="button" data-map="${key}"><canvas width="${width}" height="${height}" aria-hidden="true"></canvas>${name}</button>`,
    ).join('');
    for (const button of this.list.children) drawThumb(button.firstChild, button.dataset.map);
    this.list.onclick = (event) => {
      const key = event.target?.closest?.('[data-map]')?.dataset.map;
      if (key) this.select(key);
    };
  }
}
