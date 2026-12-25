// 竖排菜单按钮：点击触发动作，方向键与鼠标悬停移动焦点。开始页与对战菜单共用。
const STEP_BY_KEY = { ArrowUp: -1, ArrowDown: 1 };

/**
 * @param {object} options
 * @param {string} options.prefix 按钮 id 前缀，完整 id 为 `前缀-动作名`。
 * @param {readonly string[]} options.names 从上到下的动作名。
 * @param {Record<string, function(): void>} options.actions 动作名 → 回调。
 */
export function bindMenuButtons({ root, prefix, names, actions }) {
  const buttons = names.map((name) => {
    const button = root?.getElementById?.(`${prefix}-${name}`);
    if (button) {
      button.onclick = () => actions[name]?.();
      button.onpointerenter = () => button.focus?.();
    }
    return button;
  }).filter(Boolean);
  const visible = () => buttons.filter((button) => !button.hidden);

  return {
    focusFirst: () => visible()[0]?.focus?.(),
    handleKey(e) {
      const step = STEP_BY_KEY[e.key];
      if (!step) return;
      e.preventDefault?.();
      const items = visible();
      const current = items.indexOf(root?.activeElement);
      items[(current + step + items.length) % items.length]?.focus?.();
    },
    dispose() {
      for (const button of buttons) {
        button.onclick = null;
        button.onpointerenter = null;
      }
    },
  };
}
