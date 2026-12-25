// 地图工坊：选边框、拉角、摆地形，做好的地图可以直接使用或加入预设。
import { ARENA_SIZE_MAX, ARENA_SIZE_MIN, ARENA_SIZE_STEP } from '../../config/constants.js';
import { CUSTOM_NAME_MAX, CUSTOM_TERRAIN_MAX, TERRAIN_LIMITS } from '../../config/custom-map.js';
import { TERRAIN_CATALOG } from '../../config/maps.js';
import { SHAPE_CATALOG } from '../../config/shapes.js';
import { drawSketch, drawWorkshop, fitView, hitTest, reachOf, sizeAt, toArena } from '../render/workshop-scene.js';
import { BorderSketch } from './border-sketch.js';
import { MapDraft } from './map-draft.js';
import { drawTerrainIcon } from './map-guide.js';

const FALLBACK_NAME = '未命名地图';
const HINT = '拖动地形移动位置，拖白点改大小；拖黄点拉动边框的角。白色小球是对战中的实际大小，可以拖去比一比。';
const PEN_HINTS = Object.freeze({
  pen: '按住随手画，线条会自动变顺滑。',
  line: '按住拖出一条直线，接近水平或垂直时自动对正。',
  curve: '按住拖出圆弧，松手后拖白点调整弧度。',
});
const SKETCH_HINT = '每一笔都接着上一笔，画回黄圈里就会接上。';
const ANGLE_STEP = 5;
const NUDGE = 5;
const NUDGE_BY_KEY = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** 选中地形的滑块；半径与半长按直径、全长显示。 */
const FIELDS = Object.freeze({ r: 2, halfX: 2, halfY: 2, angle: 1 });
const SHAPE_ICON_SIZE = 20;

const shapeIcon = ({ points }) => {
  const path = points.map(([x, y]) => `${2 + x * SHAPE_ICON_SIZE},${4 + y * (SHAPE_ICON_SIZE - 4)}`).join(' ');
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="${path}"/></svg>`;
};

export class WorkshopView {
  /**
   * @param {object} options
   * @param {(map: object) => ({ message: string, x?: number, y?: number } | null)} options.inspectMap 能否开打的检查
   * @param {(map: object, id: number | null) => number | null} options.onSave 存为预设，返回编号；失败返回 null
   * @param {(result: object) => void} options.onClose 离开时回传 { map, id, dirty, ready, use }
   */
  constructor({ root, inspectMap = () => null, onSave, onClose }) {
    this.root = root;
    this.inspectMap = inspectMap;
    this.onSave = onSave;
    this.onClose = onClose;
    this.canvas = this.byId('workshop-canvas');
    this.ctx = this.canvas?.getContext?.('2d') ?? null;
    this.draft = null;
    /** 当前地图对应的预设编号；还没加入预设时为 null。 */
    this.id = null;
    this.dirty = false;
    this.problem = null;
    /** 已选中、等待点击场地放下的地形种类。 */
    this.tool = null;
    this.drag = null;
    /** 参考小球的位置；只显示在工坊里，不属于地图。 */
    this.ball = { x: 0, y: 0 };
    /** 正在手绘的边框与所用的笔；没有在画时为 null。 */
    this.sketch = null;
    this.pen = null;
    this.view = null;
    this.#renderPalettes();
    this.#bindEvents();
  }

  byId(id) {
    return this.root?.getElementById?.(id) ?? null;
  }

  open(map, { id = null, dirty = false } = {}) {
    this.draft = new MapDraft(map);
    this.id = id;
    this.dirty = dirty;
    this.tool = null;
    this.drag = null;
    this.sketch = null;
    this.pen = null;
    this.use = false;
    this.ball = { x: map.width / 2, y: map.height / 2 };
    const name = this.byId('workshop-name');
    if (name) name.value = map.name;
    this.byId('workshop')?.showModal?.();
    this.#refresh();
  }

  destroy() {
    this.observer?.disconnect();
    const dialog = this.byId('workshop');
    if (dialog) dialog.onclose = null;
  }

  /** 一次编辑结束：记入撤销历史、重新检查能否开打并刷新界面。 */
  #commit() {
    if (this.draft.commit()) this.dirty = true;
    this.#refresh();
  }

  #refresh(notice = '') {
    this.problem = this.inspectMap(this.draft.map);
    this.#moveBall(this.ball.x, this.ball.y);
    this.#syncControls();
    this.#showStatus(notice);
    this.view = null;
    this.#draw();
  }

  /** 参考小球不离开场地的外接矩形，免得改小场地后找不到。 */
  #moveBall(x, y) {
    const { width, height } = this.draft.map;
    this.ball = { x: Math.min(width, Math.max(0, x)), y: Math.min(height, Math.max(0, y)) };
  }

  #showStatus(notice = '') {
    const status = this.byId('workshop-status');
    if (!status) return;
    const tool = TERRAIN_CATALOG.find(({ kind }) => kind === this.tool);
    const hint = this.sketch
      ? `${PEN_HINTS[this.pen]}${SKETCH_HINT}`
      : this.problem?.message || (tool ? `点击场地放下${tool.name}。` : HINT);
    status.textContent = notice || hint;
    status.classList?.toggle('problem', Boolean(notice || (this.problem && !this.sketch)));
  }

  #syncControls() {
    const { map, item, history } = this.draft;
    const { sketch } = this;
    const setSlider = (id, value) => {
      const slider = this.byId(id);
      if (slider) slider.value = String(value);
      const output = this.byId(`${id}-value`);
      if (output) output.value = id === 'item-angle' ? `${value}°` : String(value);
    };
    for (const button of this.byId('workshop-shapes')?.children ?? []) {
      button.setAttribute('aria-pressed', String(!sketch && button.dataset.shape === map.shape));
      button.disabled = Boolean(sketch);
    }
    for (const button of this.byId('workshop-terrain')?.children ?? []) {
      button.setAttribute('aria-pressed', String(button.dataset.kind === this.tool));
      button.disabled = Boolean(sketch);
    }
    for (const button of this.byId('workshop-pens')?.children ?? []) {
      button.setAttribute('aria-pressed', String(button.dataset.pen === this.pen));
    }
    const actions = this.byId('sketch-actions');
    if (actions) actions.hidden = !sketch;
    for (const id of ['workshop-width', 'workshop-height']) {
      const slider = this.byId(id);
      if (slider) slider.disabled = Boolean(sketch);
    }
    setSlider('workshop-width', map.width);
    setSlider('workshop-height', map.height);

    const panel = this.byId('workshop-item');
    if (panel) panel.hidden = !item;
    const itemName = this.byId('item-name');
    if (item && itemName) itemName.textContent = TERRAIN_CATALOG.find(({ kind }) => kind === item.kind).name;
    for (const [field, factor] of Object.entries(FIELDS)) {
      const row = this.byId(`item-${field}-row`);
      if (row) row.hidden = item?.[field] === undefined;
      if (item?.[field] === undefined) continue;
      const slider = this.byId(`item-${field}`);
      if (slider && field !== 'angle') {
        const [min, max] = TERRAIN_LIMITS[item.kind][field];
        slider.min = String(min * factor);
        slider.max = String(max * factor);
      }
      setSlider(`item-${field}`, Math.round(item[field] * factor));
    }

    const undo = this.byId('workshop-undo');
    if (undo) undo.disabled = sketch ? sketch.isEmpty : !history.length;
    const use = this.byId('workshop-use');
    if (use) use.disabled = Boolean(this.problem || sketch);
    const save = this.byId('workshop-save');
    if (save) {
      save.disabled = Boolean(this.problem || sketch) || (this.id !== null && !this.dirty);
      save.textContent = this.id === null ? '加入预设' : this.dirty ? '保存修改' : '已加入预设';
    }
  }

  /** 拖动期间保持视图不动，松手后再重新居中。 */
  #draw() {
    if (!this.ctx) return;
    const { canvas } = this;
    const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
    const { clientWidth, clientHeight } = canvas;
    if (!clientWidth || !clientHeight) return;
    const width = Math.round(clientWidth * ratio);
    const height = Math.round(clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    this.view ??= fitView(this.draft.map, clientWidth, clientHeight);
    if (this.sketch) {
      drawSketch(this.ctx, { map: this.draft.map, ball: this.ball, sketch: this.sketch }, { view: this.view, ratio });
      return;
    }
    const { map, item } = this.draft;
    drawWorkshop(this.ctx, { map, item, ball: this.ball }, { view: this.view, ratio, problem: this.drag ? null : this.problem });
  }

  #pointOf(event) {
    const box = this.canvas.getBoundingClientRect();
    return toArena(this.view, event.clientX - box.left, event.clientY - box.top);
  }

  #startDrag(event) {
    if (!this.view || this.drag) return;
    const { draft } = this;
    const point = this.#pointOf(event);
    if (this.sketch) {
      this.#startStroke(point);
      this.canvas.setPointerCapture?.(event.pointerId);
      return;
    }
    if (this.tool) {
      const added = draft.add(this.tool, point.x, point.y);
      if (added) this.tool = null;
      const full = draft.map.terrain.length >= CUSTOM_TERRAIN_MAX;
      if (added) this.#commit();
      else this.#showStatus(full ? `最多放 ${CUSTOM_TERRAIN_MAX} 块地形。` : '要放在边框里面。');
      return;
    }
    const hit = hitTest({ map: draft.map, item: draft.item, ball: this.ball }, point, this.view.zoom);
    if (hit?.type === 'item') draft.selected = hit.index;
    else if (!hit) draft.selected = null;
    if (hit) {
      const held = hit.type === 'ball' ? this.ball : draft.item;
      this.drag = { ...hit, offsetX: held ? held.x - point.x : 0, offsetY: held ? held.y - point.y : 0 };
      this.canvas.setPointerCapture?.(event.pointerId);
    }
    this.#syncControls();
    this.#draw();
  }

  #moveDrag(event) {
    if (!this.drag) return;
    const { draft, drag } = this;
    const point = this.#pointOf(event);
    if (drag.type === 'stroke') this.sketch.extend(point);
    else if (drag.type === 'bend') this.sketch.bendTo(point);
    else if (drag.type === 'corner') draft.moveCorner(drag.index, point.x, point.y);
    else if (drag.type === 'size') draft.setField(drag.field, sizeAt(draft.item, drag.field, point));
    else if (drag.type === 'ball') this.#moveBall(point.x + drag.offsetX, point.y + drag.offsetY);
    else draft.moveItem(point.x + drag.offsetX, point.y + drag.offsetY);
    if (!this.sketch) this.#syncControls();
    this.#draw();
  }

  #endDrag() {
    if (!this.drag) return;
    const { type } = this.drag;
    this.drag = null;
    if (this.sketch) {
      this.#endStroke(type);
      return;
    }
    if (type === 'corner') this.draft.settleCorners();
    this.#commit();
  }

  /** 落笔；点在圆弧的白点上时改为调整弧度。 */
  #startStroke(point) {
    const { bendHandle } = this.sketch;
    const bends = bendHandle && Math.hypot(bendHandle.x - point.x, bendHandle.y - point.y) <= reachOf(this.view);
    this.drag = { type: bends ? 'bend' : 'stroke' };
    if (!bends) this.sketch.begin(this.pen, point);
    this.#draw();
  }

  /** 收笔；首尾已经接上就完成，圆弧先留着等玩家调整弧度。 */
  #endStroke(type) {
    if (type === 'stroke') this.sketch.finish(reachOf(this.view));
    if (this.sketch.isClosed && !this.sketch.bendHandle) this.#finishSketch();
    else this.#refresh();
  }

  #finishSketch() {
    const outline = this.sketch.toOutline();
    if (!outline || !this.draft.setOutline(outline)) {
      this.#refresh('还围不成一块场地，再多画几笔。');
      return;
    }
    this.#stopSketch();
    this.#commit();
  }

  #stopSketch() {
    this.sketch = null;
    this.pen = null;
  }

  #handleKey(event) {
    const { draft } = this;
    if (event.key === 'z' && (event.ctrlKey || event.metaKey)) this.#undo();
    else if (this.sketch) return;
    else if (draft.item && (event.key === 'Delete' || event.key === 'Backspace')) this.#edit(() => draft.remove());
    else if (draft.item && NUDGE_BY_KEY[event.key]) {
      const [dx, dy] = NUDGE_BY_KEY[event.key];
      this.#edit(() => draft.moveItem(draft.item.x + dx * NUDGE, draft.item.y + dy * NUDGE));
    } else return;
    event.preventDefault();
  }

  #edit(change) {
    change();
    this.#commit();
  }

  #undo() {
    if (this.sketch) {
      this.sketch.undo();
      this.#refresh();
      return;
    }
    if (!this.draft.undo()) return;
    this.dirty = true;
    const name = this.byId('workshop-name');
    if (name) name.value = this.draft.map.name;
    this.#refresh();
  }

  #save() {
    const id = this.onSave(this.draft.map, this.id);
    if (id === null) {
      this.#refresh('浏览器不允许保存，这张地图只能在关闭页面前使用。');
      return;
    }
    this.id = id;
    this.dirty = false;
    this.#refresh();
  }

  #close() {
    const { map } = this.draft;
    this.onClose({ map, id: this.id, dirty: this.dirty, ready: !this.problem, use: this.use });
  }

  #renderPalettes() {
    const shapes = this.byId('workshop-shapes');
    if (shapes) {
      shapes.innerHTML = SHAPE_CATALOG.map((shape) =>
        `<button type="button" data-shape="${shape.key}">${shapeIcon(shape)}${shape.name}</button>`).join('');
    }
    const terrain = this.byId('workshop-terrain');
    if (!terrain) return;
    terrain.innerHTML = TERRAIN_CATALOG.map(({ kind, name, description }) =>
      `<button type="button" data-kind="${kind}" title="${description}"><canvas width="80" height="80" aria-hidden="true"></canvas>${name}</button>`).join('');
    for (const button of terrain.children) drawTerrainIcon(button.firstChild, button.dataset.kind);
  }

  #bindSlider(id, step, change) {
    const slider = this.byId(id);
    if (!slider) return;
    slider.step = String(step);
    // 拖动时只改数值和画面，松手才记入历史、重新检查。
    slider.oninput = () => {
      change(Number(slider.value));
      this.#syncControls();
      this.view = null;
      this.#draw();
    };
    slider.onchange = () => this.#commit();
  }

  #bindEvents() {
    const on = (id, event, run) => {
      const el = this.byId(id);
      if (el) el[event] = run;
    };
    for (const id of ['workshop-width', 'workshop-height']) {
      const slider = this.byId(id);
      if (slider) Object.assign(slider, { min: String(ARENA_SIZE_MIN), max: String(ARENA_SIZE_MAX) });
    }
    this.#bindSlider('workshop-width', ARENA_SIZE_STEP, (value) => this.draft.resize(value, this.draft.map.height));
    this.#bindSlider('workshop-height', ARENA_SIZE_STEP, (value) => this.draft.resize(this.draft.map.width, value));
    for (const [field, factor] of Object.entries(FIELDS)) {
      this.#bindSlider(`item-${field}`, field === 'angle' ? ANGLE_STEP : factor, (value) => this.draft.setField(field, value / factor));
    }

    on('workshop-shapes', 'onclick', (event) => {
      const shape = event.target?.closest?.('[data-shape]')?.dataset.shape;
      if (shape) this.#edit(() => this.draft.setShape(shape));
    });
    on('workshop-terrain', 'onclick', (event) => {
      const kind = event.target?.closest?.('[data-kind]')?.dataset.kind;
      if (!kind) return;
      this.tool = this.tool === kind ? null : kind;
      this.draft.selected = null;
      this.#refresh();
    });
    on('workshop-pens', 'onclick', (event) => {
      const pen = event.target?.closest?.('[data-pen]')?.dataset.pen;
      if (!pen) return;
      this.pen = pen;
      this.sketch ??= new BorderSketch();
      this.tool = null;
      this.draft.selected = null;
      this.#refresh();
    });
    on('sketch-finish', 'onclick', () => this.#finishSketch());
    on('sketch-cancel', 'onclick', () => {
      this.#stopSketch();
      this.#refresh();
    });
    on('workshop-name', 'onchange', (event) => {
      const name = event.target.value.trim().slice(0, CUSTOM_NAME_MAX) || FALLBACK_NAME;
      event.target.value = name;
      this.#edit(() => this.draft.rename(name));
    });
    on('item-copy', 'onclick', () => this.#edit(() => this.draft.duplicate()));
    on('item-remove', 'onclick', () => this.#edit(() => this.draft.remove()));
    on('workshop-undo', 'onclick', () => this.#undo());
    on('workshop-save', 'onclick', () => this.#save());
    on('workshop-use', 'onclick', () => {
      this.use = true;
      this.byId('workshop').close();
    });
    // 返回按钮、Esc 与「使用」都走关闭事件，未保存的改动由调用方留作草稿。
    on('workshop', 'onclose', () => this.#close());

    if (!this.canvas) return;
    Object.assign(this.canvas, {
      onpointerdown: (event) => this.#startDrag(event),
      onpointermove: (event) => this.#moveDrag(event),
      onpointerup: () => this.#endDrag(),
      onpointercancel: () => this.#endDrag(),
      onkeydown: (event) => this.#handleKey(event),
    });
    if (typeof globalThis.ResizeObserver === 'function') {
      this.observer = new globalThis.ResizeObserver(() => {
        if (!this.draft || this.drag) return;
        this.view = null;
        this.#draw();
      });
      this.observer.observe(this.canvas);
    }
  }
}
