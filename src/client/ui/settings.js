// 设置弹窗：地图、道具、场地尺寸、声音与震屏开关。地图、道具与尺寸从下一局开始生效。
import {
  ARENA_SIZE_MAX,
  ARENA_SIZE_MIN,
  ARENA_SIZE_STEP,
  DEFAULT_ARENA_HEIGHT,
  DEFAULT_ARENA_WIDTH,
} from '../../config/constants.js';
import { ITEM_CATALOG } from '../../config/items.js';
import { MAP_BY_KEY, SHAPED_SIZE_DEFAULT, shapedArenaSize } from '../../config/maps.js';
import { MapSelect } from './map-select.js';

export function snapSize(value) {
  const num = Number(value);
  const clamped = Math.min(
    ARENA_SIZE_MAX,
    Math.max(ARENA_SIZE_MIN, Number.isFinite(num) ? num : ARENA_SIZE_MIN),
  );
  const snapped = Math.round(clamped / ARENA_SIZE_STEP) * ARENA_SIZE_STEP;
  return Math.min(ARENA_SIZE_MAX, Math.max(ARENA_SIZE_MIN, snapped));
}

export class SettingsView {
  constructor({ root } = {}) {
    this.root = root ?? globalThis.document ?? null;
    this.maps = new MapSelect({ root: this.root, onSelect: (map) => this.#syncSizeControls(map) });
    const note = this.byId('items-note');
    if (note) note.textContent = ITEM_CATALOG.map((item) => `${item.name}：${item.description}`).join('；') + '。';
    this.#bindEvents();
  }

  byId(id) {
    return this.root?.getElementById?.(id) ?? null;
  }

  open() {
    const dialog = this.byId('config');
    if (dialog && !dialog.open) dialog.showModal();
  }

  /** 下一局的场地尺寸、地图与道具开关。 */
  getMatchOptions() {
    const map = MAP_BY_KEY[this.maps.nextMapKey()];
    return {
      ...(map.shape ? shapedArenaSize(map, this.#shapedWidth()) : this.getArenaSize()),
      mapKey: map.key,
      items: Boolean(this.byId('items-toggle')?.checked),
    };
  }

  /** 矩形地图的场地尺寸。 */
  getArenaSize() {
    return {
      width: snapSize(this.byId('wide')?.value ?? DEFAULT_ARENA_WIDTH),
      height: snapSize(this.byId('tall')?.value ?? DEFAULT_ARENA_HEIGHT),
    };
  }

  setSize(w, h) {
    const widthEl = this.byId('wide');
    const heightEl = this.byId('tall');
    const sw = snapSize(w);
    const sh = snapSize(h);
    if (widthEl) widthEl.value = String(sw);
    if (heightEl) heightEl.value = String(sh);
    this.syncSizeUi();
  }

  syncSizeUi() {
    const widthEl = this.byId('wide');
    const heightEl = this.byId('tall');
    const w = snapSize(widthEl?.value ?? DEFAULT_ARENA_WIDTH);
    const h = snapSize(heightEl?.value ?? DEFAULT_ARENA_HEIGHT);
    if (widthEl) widthEl.value = String(w);
    if (heightEl) heightEl.value = String(h);

    const ow = this.byId('ow');
    if (ow) ow.value = String(w);
    const oh = this.byId('oh');
    if (oh) oh.value = String(h);
    const ratio = this.byId('ratio');
    if (ratio) ratio.textContent = `${w} × ${h}`;

    this.byId('portrait')?.setAttribute?.('aria-pressed', String(w < h));
    this.byId('landscape')?.setAttribute?.('aria-pressed', String(w > h));
    this.byId('square')?.setAttribute?.('aria-pressed', String(w === h));

    for (const el of this.root?.querySelectorAll?.('[data-ratio]') ?? []) {
      el.textContent =
        h > w
          ? el.dataset?.ratio === '2'
            ? '1 : 2'
            : '2 : 3'
          : el.dataset?.ratio === '2'
            ? '2 : 1'
            : '3 : 2';
    }
  }

  destroy() {
    this.maps.destroy();
    for (const id of ['config', 'wide', 'tall', 'shape-size', 'landscape', 'portrait', 'square']) {
      const el = this.byId(id);
      if (!el) continue;
      el.onclick = null;
      el.oninput = null;
    }
    for (const el of this.root?.querySelectorAll?.('[data-ratio]') ?? []) {
      el.onclick = null;
    }
  }

  #shapedWidth() {
    return snapSize(this.byId('shape-size')?.value ?? SHAPED_SIZE_DEFAULT);
  }

  /** 非矩形地图只能调大小；「随机」两种地图都可能抽到，两组控件都显示。 */
  #syncSizeControls(map) {
    const isRandom = !MAP_BY_KEY[map.key];
    const rect = this.byId('rect-controls');
    if (rect) rect.hidden = Boolean(map.shape);
    const shaped = this.byId('shape-controls');
    if (shaped) shaped.hidden = !map.shape && !isRandom;
    const name = this.byId('shape-size-name');
    if (name) name.textContent = isRandom ? '非矩形地图大小' : '大小';
    this.#syncShapedSize();
  }

  #syncShapedSize() {
    const output = this.byId('shape-size-value');
    if (output) output.value = String(this.#shapedWidth());
  }

  #orient(vertical) {
    const { width: w, height: h } = this.getArenaSize();
    const shortSide = Math.min(w, h);
    let longSide = Math.max(w, h);
    let side = shortSide;
    if (longSide === shortSide) {
      longSide = snapSize(shortSide * 1.8);
      side = snapSize(Math.min(shortSide, longSide / 1.8));
      if (longSide === side) {
        longSide = snapSize(side + ARENA_SIZE_STEP);
      }
    }
    this.setSize(vertical ? side : longSide, vertical ? longSide : side);
  }

  #bindEvents() {
    const dialog = this.byId('config');
    if (dialog) {
      dialog.onclick = (e) => {
        if (e?.target === dialog) dialog.close();
      };
    }

    const widthEl = this.byId('wide');
    const heightEl = this.byId('tall');
    if (widthEl) widthEl.oninput = () => this.syncSizeUi();
    if (heightEl) heightEl.oninput = () => this.syncSizeUi();
    const shapeSize = this.byId('shape-size');
    if (shapeSize) shapeSize.oninput = () => this.#syncShapedSize();

    const landscapeBtn = this.byId('landscape');
    if (landscapeBtn) landscapeBtn.onclick = () => this.#orient(false);

    const portraitBtn = this.byId('portrait');
    if (portraitBtn) portraitBtn.onclick = () => this.#orient(true);

    const squareBtn = this.byId('square');
    if (squareBtn) {
      squareBtn.onclick = () => {
        const { width: w, height: h } = this.getArenaSize();
        const d = snapSize(Math.min(w, h));
        this.setSize(d, d);
      };
    }

    for (const el of this.root?.querySelectorAll?.('[data-ratio]') ?? []) {
      el.onclick = () => {
        const ratio = Number(el.dataset?.ratio);
        if (!Number.isFinite(ratio) || ratio <= 0) return;
        const { width: curW, height: curH } = this.getArenaSize();
        const maxShort = Math.floor(ARENA_SIZE_MAX / ratio / ARENA_SIZE_STEP) * ARENA_SIZE_STEP;
        const shortSide = snapSize(Math.min(curW, curH, maxShort));
        const longSide = snapSize(shortSide * ratio);
        if (curH > curW) this.setSize(shortSide, longSide);
        else this.setSize(longSide, shortSide);
      };
    }
  }
}
