// 地图预设的保存：自制地图存在浏览器本地，读取时丢弃格式不对的数据。
import { validateCustomMap } from '../../config/custom-map.js';

const STORAGE_KEY = 'orb-duel:maps';

/** 浏览器禁用本地存储时，连读取 localStorage 属性都会抛错。 */
function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class MapStore {
  constructor({ storage = browserStorage() } = {}) {
    this.storage = storage;
    this.presets = this.#load();
  }

  find(id) {
    return this.presets.find((preset) => preset.id === id);
  }

  /** 新增或更新一张预设；返回编号，浏览器拒绝保存时返回 null。 */
  save(map, id = null) {
    const known = this.find(id);
    const nextId = known ? id : Math.max(0, ...this.presets.map((preset) => preset.id)) + 1;
    const preset = { id: nextId, map: structuredClone(map) };
    const presets = known
      ? this.presets.map((item) => (item.id === id ? preset : item))
      : [...this.presets, preset];
    return this.#write(presets) ? nextId : null;
  }

  remove(id) {
    return this.#write(this.presets.filter((preset) => preset.id !== id));
  }

  #load() {
    try {
      const saved = JSON.parse(this.storage?.getItem(STORAGE_KEY) ?? '[]');
      if (!Array.isArray(saved)) return [];
      return saved.filter((preset) => Number.isInteger(preset?.id) && !validateCustomMap(preset.map).length);
    } catch {
      return [];
    }
  }

  #write(presets) {
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(presets));
    } catch {
      return false;
    }
    this.presets = presets;
    return true;
  }
}
