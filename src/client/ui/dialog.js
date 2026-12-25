// 小弹窗的开关：open 与 close 可重复调用，点弹窗外侧关闭。
export function bindDialog(root, id) {
  const dialog = root?.getElementById?.(id) ?? null;
  const close = () => {
    if (dialog?.open) dialog.close();
  };
  if (dialog) {
    dialog.onclick = (e) => {
      if (e?.target === dialog) close();
    };
  }
  return {
    open() {
      if (dialog && !dialog.open) dialog.showModal();
    },
    close,
    dispose() {
      if (dialog) dialog.onclick = null;
    },
  };
}
