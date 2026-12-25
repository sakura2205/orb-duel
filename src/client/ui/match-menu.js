// 对战菜单：Esc 或顶栏按钮打开，打开期间对局停住。
import { bindMenuButtons } from './menu-buttons.js';

const ITEMS = ['resume', 'random', 'relay', 'boss', 'maps', 'settings', 'title'];

export class MatchMenuView {
  /** @param {Record<string, function(): void>} options.actions 菜单项名 → 回调，resume 由本视图处理。 */
  constructor({ root, actions = {} } = {}) {
    this.dialog = root?.getElementById?.('match-menu') ?? null;
    this.menu = bindMenuButtons({
      root,
      prefix: 'menu',
      names: ITEMS,
      actions: { ...actions, resume: () => this.close() },
    });
    if (this.dialog) {
      this.dialog.onkeydown = (e) => this.menu.handleKey(e);
      this.dialog.onclick = (e) => {
        if (e?.target === this.dialog) this.close();
      };
    }
  }

  open() {
    if (!this.dialog || this.dialog.open) return;
    this.dialog.showModal();
    this.menu.focusFirst();
  }

  close() {
    if (this.dialog?.open) this.dialog.close();
  }

  destroy() {
    this.menu.dispose();
    if (this.dialog) {
      this.dialog.onkeydown = null;
      this.dialog.onclick = null;
    }
  }
}
