// 场地尺寸控件：矩形地图调宽高、方向与比例，非矩形地图只调大小。
import {
  ARENA_SIZE_MAX,
  ARENA_SIZE_MIN,
  ARENA_SIZE_STEP,
  DEFAULT_ARENA_HEIGHT,
  DEFAULT_ARENA_WIDTH,
} from '../../config/constants.js';
import { SHAPED_SIZE_DEFAULT, shapedArenaSize } from '../../config/maps.js';

export function snapSize(value) {
  const num = Number(value);
  const clamped = Math.min(
    ARENA_SIZE_MAX,
    Math.max(ARENA_SIZE_MIN, Number.isFinite(num) ? num : ARENA_SIZE_MIN),
  );
  const snapped = Math.round(clamped / ARENA_SIZE_STEP) * ARENA_SIZE_STEP;
  return Math.min(ARENA_SIZE_MAX, Math.max(ARENA_SIZE_MIN, snapped));
}

export class ArenaSizeControls {
  /** @param {{ onChange?: () => void }} options onChange 在尺寸变化后调用 */
  constructor({ root, onChange = () => {} }) {
    this.root = root;
    this.onChange = onChange;
    this.#bindEvents();
  }

  byId(id) {
    return this.root?.getElementById?.(id) ?? null;
  }

  /** 该地图下一局的场地尺寸。 */
  sizeFor(map) {
    return map.shape ? shapedArenaSize(map, this.#shapedWidth()) : this.#rectSize();
  }

  /** 按选中的地图显示对应的控件；自制地图自带尺寸，两组都不显示。 */
  show({ rect, shaped }) {
    const rectBox = this.byId('rect-controls');
    if (rectBox) rectBox.hidden = !rect;
    const shapedBox = this.byId('shape-controls');
    if (shapedBox) shapedBox.hidden = !shaped;
    const name = this.byId('shape-size-name');
    if (name) name.textContent = rect ? '非矩形地图大小' : '大小';
    this.#syncUi();
  }

  setSize(w, h) {
    const widthEl = this.byId('wide');
    const heightEl = this.byId('tall');
    if (widthEl) widthEl.value = String(snapSize(w));
    if (heightEl) heightEl.value = String(snapSize(h));
    this.#syncUi();
    this.onChange();
  }

  destroy() {
    for (const id of ['wide', 'tall', 'shape-size', 'landscape', 'portrait', 'square']) {
      const el = this.byId(id);
      if (!el) continue;
      el.onclick = null;
      el.oninput = null;
    }
    for (const el of this.#ratioButtons()) el.onclick = null;
  }

  #rectSize() {
    return {
      width: snapSize(this.byId('wide')?.value ?? DEFAULT_ARENA_WIDTH),
      height: snapSize(this.byId('tall')?.value ?? DEFAULT_ARENA_HEIGHT),
    };
  }

  #shapedWidth() {
    return snapSize(this.byId('shape-size')?.value ?? SHAPED_SIZE_DEFAULT);
  }

  #ratioButtons() {
    return this.root?.querySelectorAll?.('[data-ratio]') ?? [];
  }

  #syncUi() {
    const { width, height } = this.#rectSize();
    const outputs = { ow: width, oh: height, 'shape-size-value': this.#shapedWidth() };
    for (const [id, value] of Object.entries(outputs)) {
      const output = this.byId(id);
      if (output) output.value = String(value);
    }
    const ratio = this.byId('ratio');
    if (ratio) ratio.textContent = `${width} × ${height}`;

    this.byId('portrait')?.setAttribute?.('aria-pressed', String(width < height));
    this.byId('landscape')?.setAttribute?.('aria-pressed', String(width > height));
    this.byId('square')?.setAttribute?.('aria-pressed', String(width === height));

    for (const el of this.#ratioButtons()) {
      const [long, short] = el.dataset?.ratio === '2' ? [2, 1] : [3, 2];
      el.textContent = height > width ? `${short} : ${long}` : `${long} : ${short}`;
    }
  }

  #orient(vertical) {
    const { width, height } = this.#rectSize();
    const shortSide = Math.min(width, height);
    let longSide = Math.max(width, height);
    let side = shortSide;
    if (longSide === shortSide) {
      longSide = snapSize(shortSide * 1.8);
      side = snapSize(Math.min(shortSide, longSide / 1.8));
      if (longSide === side) longSide = snapSize(side + ARENA_SIZE_STEP);
    }
    this.setSize(vertical ? side : longSide, vertical ? longSide : side);
  }

  #applyRatio(ratio) {
    if (!Number.isFinite(ratio) || ratio <= 0) return;
    const { width, height } = this.#rectSize();
    const maxShort = Math.floor(ARENA_SIZE_MAX / ratio / ARENA_SIZE_STEP) * ARENA_SIZE_STEP;
    const shortSide = snapSize(Math.min(width, height, maxShort));
    const longSide = snapSize(shortSide * ratio);
    if (height > width) this.setSize(shortSide, longSide);
    else this.setSize(longSide, shortSide);
  }

  #bindEvents() {
    const changed = () => {
      this.#syncUi();
      this.onChange();
    };
    for (const id of ['wide', 'tall', 'shape-size']) {
      const slider = this.byId(id);
      if (slider) slider.oninput = changed;
    }
    const clicks = {
      landscape: () => this.#orient(false),
      portrait: () => this.#orient(true),
      square: () => {
        const { width, height } = this.#rectSize();
        const side = Math.min(width, height);
        this.setSize(side, side);
      },
    };
    for (const [id, run] of Object.entries(clicks)) {
      const button = this.byId(id);
      if (button) button.onclick = run;
    }
    for (const el of this.#ratioButtons()) el.onclick = () => this.#applyRatio(Number(el.dataset?.ratio));
  }
}
