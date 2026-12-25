// 开始页：街机标题菜单。背景与插画由注入的 layers 绘制，本视图只管菜单与开关。

import { bindMenuButtons } from './menu-buttons.js';

const ITEMS = ['continue', 'start', 'random', 'relay', 'boss', 'codex', 'maps', 'settings'];

export class TitleView {
  /**
   * @param {object} options
   * @param {Array<{draw: function(number): void}>} options.layers 按从后到前顺序绘制的画面层。
   * @param {Record<string, function(): void>} options.actions 菜单项名 → 回调。
   */
  constructor({ root, layers = [], actions = {} } = {}) {
    this.root = root ?? globalThis.document ?? null;
    this.layers = layers;
    this.dialog = this.byId('title');
    this.time = 0;
    this.lastNow = null;
    this.still = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    this.menu = bindMenuButtons({ root: this.root, prefix: 'title', names: ITEMS, actions });

    if (this.dialog) {
      // 开始页是最外层，Esc 不应把它关掉（Chrome 只允许拦截一次 cancel，按键也要拦）。
      this.dialog.oncancel = (e) => e.preventDefault?.();
      this.dialog.onkeydown = (e) => {
        if (e.key === 'Escape') e.preventDefault?.();
        else this.menu.handleKey(e);
      };
    }
  }

  byId(id) {
    return this.root?.getElementById?.(id) ?? null;
  }

  get isOpen() {
    return Boolean(this.dialog?.open);
  }

  open({ canContinue = false } = {}) {
    if (!this.dialog) return;
    const continueButton = this.byId('title-continue');
    if (continueButton) continueButton.hidden = !canContinue;
    this.lastNow = null;
    // 页面里默认 open，脚本接手后要转为模态，才能挡住下面的对战界面。
    if (this.dialog.open) this.dialog.close();
    this.dialog.showModal();
    this.menu.focusFirst();
  }

  close() {
    if (this.isOpen) this.dialog.close();
  }

  tick(now) {
    if (!this.isOpen) return;
    if (!this.still && this.lastNow != null) this.time += Math.min(0.1, Math.max(0, (now - this.lastNow) / 1000));
    this.lastNow = now;
    for (const layer of this.layers) layer.draw(this.time);
  }

  destroy() {
    this.menu.dispose();
    if (this.dialog) {
      this.dialog.oncancel = null;
      this.dialog.onkeydown = null;
    }
  }
}
