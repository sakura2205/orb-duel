// 地图选择：设置弹窗里的地图缩略图列表，另有「随机」每局换一张。
import { DEFAULT_ARENA_HEIGHT, DEFAULT_ARENA_WIDTH } from '../../config/constants.js';
import { DEFAULT_MAP_KEY, MAP_BY_KEY, MAP_CATALOG, resolveTerrain } from '../../config/maps.js';
import { drawRandomMapSign, drawTerrain } from '../render/terrain.js';

const RANDOM_MAP = Object.freeze({ key: 'random', name: '随机', description: '每一局随机换一张有地形的地图。' });
const CHOICES = [...MAP_CATALOG, RANDOM_MAP];
const THUMB_SCALE = 0.24;

function drawThumb(canvas, mapKey) {
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return;
  ctx.setTransform(THUMB_SCALE, 0, 0, THUMB_SCALE, 0, 0);
  if (mapKey === RANDOM_MAP.key) {
    drawRandomMapSign(ctx, DEFAULT_ARENA_WIDTH / 2, DEFAULT_ARENA_HEIGHT / 2, 120);
  } else {
    drawTerrain(ctx, resolveTerrain(mapKey, DEFAULT_ARENA_WIDTH, DEFAULT_ARENA_HEIGHT));
  }
}

export class MapSelect {
  constructor({ root, random = Math.random }) {
    this.random = random;
    this.list = root?.getElementById?.('maps') ?? null;
    this.note = root?.getElementById?.('map-note') ?? null;
    this.shortcut = root?.getElementById?.('picker-settings') ?? null;
    this.#render();
    this.select(DEFAULT_MAP_KEY);
  }

  select(key) {
    this.selected = CHOICES.find((choice) => choice.key === key);
    for (const button of this.list?.children ?? []) {
      button.setAttribute('aria-pressed', String(button.dataset.map === key));
    }
    if (this.note) this.note.textContent = this.selected.description;
    if (this.shortcut) this.shortcut.textContent = `地图：${this.selected.name} · 设置`;
  }

  /** 下一局使用的地图；选了「随机」时每次调用重新抽取，不会抽到空场。 */
  nextMapKey() {
    if (MAP_BY_KEY[this.selected.key]) return this.selected.key;
    const pool = MAP_CATALOG.filter((map) => map.terrain.length);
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
