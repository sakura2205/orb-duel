// 地图页面：挑选自带地图、随机地图与自己做的地图，调整场地尺寸，进入地图工坊。
import { DEFAULT_ARENA_HEIGHT, DEFAULT_ARENA_WIDTH } from '../../config/constants.js';
import { customizeMap, defaultCorners, mapOf } from '../../config/custom-map.js';
import { DEFAULT_MAP_KEY, MAP_BY_KEY, MAP_CATALOG, TERRAIN_CATALOG } from '../../config/maps.js';
import { drawMapThumb } from '../render/map-thumb.js';
import { ArenaSizeControls } from './arena-size.js';
import { renderMapGuide } from './map-guide.js';
import { MapStore } from './map-store.js';
import { WorkshopView } from './workshop.js';

const RANDOM_KEY = 'random';
const DRAFT_PREFIX = 'draft-';
const RANDOM_MAP = Object.freeze({
  name: '随机',
  description: '每一局随机换一张地图，自带地图（不含经典）和我的预设都会抽到。',
  terrain: TERRAIN_CATALOG,
});
const THUMB_WIDTH = 240;
const THUMB_HEIGHT = 124;

const presetKey = (id) => `preset-${id}`;

export class MapRoomView {
  /**
   * @param {object} options
   * @param {(map: object) => ({ message: string } | null)} options.inspectMap 自制地图能否开打的检查
   * @param {Storage} [options.storage] 预设的保存位置，缺省为浏览器本地存储
   */
  constructor({ root, inspectMap, random = Math.random, storage } = {}) {
    this.root = root ?? globalThis.document ?? null;
    this.random = random;
    this.store = new MapStore({ storage });
    /** 离开工坊时还没加入预设的地图：{ key, map, id, ready }，id 为它修改自哪张预设。 */
    this.drafts = [];
    this.draftCount = 0;
    /** 正在工坊里修改的自制地图。 */
    this.editingKey = null;
    this.selectedKey = DEFAULT_MAP_KEY;
    this.size = new ArenaSizeControls({ root: this.root, onChange: () => this.#renderPreview() });
    this.workshop = new WorkshopView({
      root: this.root,
      inspectMap,
      onSave: (map, id) => this.store.save(map, id),
      onClose: (result) => this.#leaveWorkshop(result),
    });
    this.#bindEvents();
    this.#renderCatalog();
    this.#renderOwn();
    this.select(DEFAULT_MAP_KEY);
  }

  byId(id) {
    return this.root?.getElementById?.(id) ?? null;
  }

  open() {
    const dialog = this.byId('map-room');
    if (!dialog || dialog.open) return;
    dialog.showModal();
    this.#renderPreview();
  }

  select(key) {
    this.selectedKey = key;
    for (const list of ['maps', 'my-maps']) {
      for (const button of this.byId(list)?.children ?? []) {
        button.setAttribute('aria-pressed', String(button.dataset.map === key));
      }
    }
    const arena = this.#arenaOf(key);
    const map = arena ? mapOf(arena) : RANDOM_MAP;
    const isOwn = Boolean(arena?.customMap);
    this.size.show({ rect: !isOwn && !map.shape, shaped: !isOwn && (Boolean(map.shape) || !arena) });

    const shortcut = this.byId('picker-maps');
    if (shortcut) shortcut.textContent = `地图：${map.name}`;
    const name = this.byId('map-name');
    if (name) name.textContent = map.name;
    renderMapGuide({ note: this.byId('map-note'), legend: this.byId('map-legend') }, map);
    const edit = this.byId('map-edit');
    if (edit) edit.hidden = !arena;
    const remove = this.byId('map-delete');
    if (remove) {
      remove.hidden = !isOwn;
      remove.textContent = '删除';
    }
    this.#renderPreview();
  }

  /** 下一局使用的地图与场地尺寸；选了「随机」时每次调用重新抽取。 */
  getMatchOptions() {
    const arena = this.#arenaOf(this.selectedKey);
    if (arena) return arena;
    const pool = [
      ...MAP_CATALOG.map((map) => map.key).filter((key) => key !== DEFAULT_MAP_KEY),
      ...this.store.presets.map((preset) => presetKey(preset.id)),
    ];
    return this.#arenaOf(pool[Math.floor(this.random() * pool.length)]);
  }

  setSize(width, height) {
    this.size.setSize(width, height);
  }

  destroy() {
    this.size.destroy();
    this.workshop.destroy();
    for (const id of ['maps', 'my-maps', 'map-new', 'map-edit', 'map-delete']) {
      const el = this.byId(id);
      if (el) el.onclick = null;
    }
  }

  /** 地图对应的开局参数；随机地图返回 null。 */
  #arenaOf(key) {
    if (key === RANDOM_KEY) return null;
    const own = this.#ownMap(key);
    if (own) return { width: own.width, height: own.height, customMap: own };
    return { ...this.size.sizeFor(mapOf({ mapKey: key })), mapKey: key };
  }

  #ownMap(key) {
    return (this.#draftOf(key) ?? this.#presetOf(key))?.map;
  }

  #draftOf(key) {
    return this.drafts.find((draft) => draft.key === key);
  }

  #presetOf(key) {
    return this.store.presets.find((preset) => presetKey(preset.id) === key);
  }

  #renderCatalog() {
    this.#renderTiles('maps', [...MAP_CATALOG, { key: RANDOM_KEY, name: RANDOM_MAP.name }]);
  }

  #renderOwn() {
    this.#renderTiles('my-maps', [
      ...this.drafts.map(({ key, map }) => ({ key, name: `${map.name}（未加入预设）` })),
      ...this.store.presets.map(({ id, map }) => ({ key: presetKey(id), name: map.name })),
    ]);
    const empty = this.byId('my-maps-empty');
    if (empty) empty.hidden = this.drafts.length + this.store.presets.length > 0;
  }

  #renderTiles(listId, tiles) {
    const list = this.byId(listId);
    if (!list) return;
    list.innerHTML = tiles.map(({ key }) =>
      `<button type="button" data-map="${key}"><canvas width="${THUMB_WIDTH}" height="${THUMB_HEIGHT}" aria-hidden="true"></canvas><span></span></button>`,
    ).join('');
    tiles.forEach(({ key, name }, i) => {
      const button = list.children[i];
      // 名称由玩家输入，只能按纯文本写入
      button.lastChild.textContent = name;
      drawMapThumb(button.firstChild, this.#thumbArena(key));
    });
  }

  /** 缩略图不随尺寸滑块变化，自带矩形地图统一按默认尺寸画。 */
  #thumbArena(key) {
    const arena = this.#arenaOf(key);
    if (!arena || arena.customMap || mapOf(arena).shape) return arena;
    return { width: DEFAULT_ARENA_WIDTH, height: DEFAULT_ARENA_HEIGHT, mapKey: key };
  }

  #renderPreview() {
    drawMapThumb(this.byId('map-preview'), this.#arenaOf(this.selectedKey));
  }

  #blankMap() {
    const width = DEFAULT_ARENA_WIDTH;
    const height = DEFAULT_ARENA_HEIGHT;
    return {
      name: `我的地图${this.store.presets.length + 1}`,
      shape: 'rect',
      width,
      height,
      corners: defaultCorners('rect', width, height),
      terrain: [],
    };
  }

  /** 打开草稿时先把它取出，离开工坊还有未保存的改动再放回。 */
  #edit(key) {
    const draft = this.#draftOf(key);
    const preset = this.#presetOf(key);
    this.editingKey = draft || preset ? key : null;
    if (draft) {
      this.drafts = this.drafts.filter((item) => item !== draft);
      this.workshop.open(draft.map, { id: draft.id, dirty: true });
    } else if (preset) {
      this.workshop.open(preset.map, { id: preset.id });
    } else {
      this.workshop.open(customizeMap(this.#arenaOf(key)));
    }
  }

  /** 离开工坊：没保存的改动留作草稿；选择使用，或改的正是当前地图时，选中改好的这一张。 */
  #leaveWorkshop({ map, id, dirty, ready, use }) {
    let key = id === null ? null : presetKey(id);
    if (dirty || (use && !key)) {
      key = this.editingKey?.startsWith(DRAFT_PREFIX) ? this.editingKey : `${DRAFT_PREFIX}${(this.draftCount += 1)}`;
      this.drafts.push({ key, map, id, ready });
    }
    const wasSelected = this.editingKey === this.selectedKey;
    this.editingKey = null;
    this.#renderOwn();
    if (ready && key && (use || wasSelected)) this.select(key);
    else this.select(this.#isPlayable(this.selectedKey) ? this.selectedKey : DEFAULT_MAP_KEY);
  }

  #isPlayable(key) {
    return key === RANDOM_KEY || Boolean(MAP_BY_KEY[key] || this.#presetOf(key) || this.#draftOf(key)?.ready);
  }

  /** 删除要点两次，防止误触。 */
  #removeSelected(button) {
    if (button.textContent === '删除') {
      button.textContent = '再点一次删除';
      return;
    }
    const preset = this.#presetOf(this.selectedKey);
    if (preset) this.store.remove(preset.id);
    else this.drafts = this.drafts.filter((draft) => draft.key !== this.selectedKey);
    this.#renderOwn();
    this.select(DEFAULT_MAP_KEY);
  }

  #bindEvents() {
    const onPick = (event) => {
      const key = event.target?.closest?.('[data-map]')?.dataset.map;
      if (!key) return;
      if (this.#isPlayable(key)) this.select(key);
      else this.#edit(key);
    };
    const clicks = {
      maps: onPick,
      'my-maps': onPick,
      'map-new': () => this.workshop.open(this.#blankMap()),
      'map-edit': () => this.#edit(this.selectedKey),
      'map-delete': (event) => this.#removeSelected(event.currentTarget),
    };
    for (const [id, run] of Object.entries(clicks)) {
      const el = this.byId(id);
      if (el) el.onclick = run;
    }
  }
}
