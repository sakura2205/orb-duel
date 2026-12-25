// 重复角色换色：绘制期间把画布收到的颜色逐一换成该席位的配色，角色插件无需感知。
const STYLE_PROPS = ['fillStyle', 'strokeStyle', 'shadowColor'];

/** 用 recolor 染色执行一次绘制；recolor 为空或画布不支持时原样绘制。 */
export function withRecolor(ctx, recolor, draw) {
  const proto = recolor ? Object.getPrototypeOf(ctx) : null;
  const props = STYLE_PROPS.filter((prop) => proto && Object.getOwnPropertyDescriptor(proto, prop)?.set);
  for (const prop of props) {
    const native = Object.getOwnPropertyDescriptor(proto, prop);
    Object.defineProperty(ctx, prop, {
      configurable: true,
      get() { return native.get.call(this); },
      set(value) { native.set.call(this, recolor(value)); },
    });
  }
  try {
    draw();
  } finally {
    for (const prop of props) delete ctx[prop];
  }
}

/** 光晕与金面取自共享贴图缓存，不经过 withRecolor，需要在取用时换色。 */
export function recolorSprites(sprites, recolor) {
  if (!sprites || !recolor) return sprites;
  return Object.assign(Object.create(sprites), {
    drawGlow: (ctx, x, y, radius, color, alpha) =>
      sprites.drawGlow(ctx, x, y, radius, recolor(color), alpha),
    getGoldFaceGradient: () => '#ffd768',
  });
}
