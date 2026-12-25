// 设置弹窗：道具、随机乱斗人数、声音与震屏开关。道具与人数从下一局开始生效。
import { MAX_SEATS, MIN_SEATS } from '../../config/constants.js';
import { ITEM_CATALOG } from '../../config/items.js';
import { bindRangeField } from './range-field.js';

export class SettingsView {
  constructor({ root } = {}) {
    this.root = root ?? globalThis.document ?? null;
    const note = this.byId('items-note');
    if (note) note.textContent = ITEM_CATALOG.map((item) => `${item.name}：${item.description}`).join('；') + '。从下一局开始生效。';
    // 最少不能超过最多：拖动一端越过另一端时，把另一端一起带走。
    const range = { min: MIN_SEATS, max: MAX_SEATS };
    this.brawlMin = bindRangeField(this.root, {
      ...range, id: 'brawl-min', value: MIN_SEATS, onChange: (value) => this.brawlMax.set(Math.max(value, this.brawlMax.value)),
    });
    this.brawlMax = bindRangeField(this.root, {
      ...range, id: 'brawl-max', value: MAX_SEATS, onChange: (value) => this.brawlMin.set(Math.min(value, this.brawlMin.value)),
    });
    const dialog = this.byId('config');
    if (dialog) {
      dialog.onclick = (e) => {
        if (e?.target === dialog) dialog.close();
      };
    }
  }

  byId(id) {
    return this.root?.getElementById?.(id) ?? null;
  }

  open() {
    const dialog = this.byId('config');
    if (dialog && !dialog.open) dialog.showModal();
  }

  /** 下一局的道具开关。 */
  getMatchOptions() {
    return { items: Boolean(this.byId('items-toggle')?.checked) };
  }

  /** 随机乱斗的人数范围；两端相同就是固定人数。 */
  getBrawlRange() {
    return { min: this.brawlMin.value, max: this.brawlMax.value };
  }

  destroy() {
    this.brawlMin.dispose();
    this.brawlMax.dispose();
    const dialog = this.byId('config');
    if (dialog) dialog.onclick = null;
  }
}
