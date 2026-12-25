// 带读数的滑块：<input type="range" id="x"> 配 <output id="x-value">。
/**
 * @param {{ id: string, min: number, max: number, value: number, onChange?: (value: number) => void }} options
 *   onChange 只在用户拖动时调用。
 */
export function bindRangeField(root, { id, min, max, value, onChange = () => {} }) {
  const input = root?.getElementById?.(id) ?? null;
  const output = root?.getElementById?.(`${id}-value`) ?? null;
  let current;

  function set(next) {
    current = Math.min(max, Math.max(min, Math.round(next)));
    if (input) input.value = String(current);
    if (output) output.textContent = String(current);
  }

  if (input) {
    Object.assign(input, { min: String(min), max: String(max), step: '1' });
    input.oninput = () => {
      set(Number(input.value));
      onChange(current);
    };
  }
  set(value);

  return {
    get value() { return current; },
    set,
    dispose() {
      if (input) input.oninput = null;
    },
  };
}
