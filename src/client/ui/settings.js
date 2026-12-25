// 设置弹窗：道具、声音与震屏开关。道具从下一局开始生效。
import { ITEM_CATALOG } from '../../config/items.js';

export class SettingsView {
  constructor({ root } = {}) {
    this.root = root ?? globalThis.document ?? null;
    const note = this.byId('items-note');
    if (note) note.textContent = ITEM_CATALOG.map((item) => `${item.name}：${item.description}`).join('；') + '。从下一局开始生效。';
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

  destroy() {
    const dialog = this.byId('config');
    if (dialog) dialog.onclick = null;
  }
}
