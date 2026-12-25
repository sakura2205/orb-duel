// 按需惰性生成的角色肖像缓存（复用 createBallSnapshot + ClientRoleVisualPlugin.drawBody 与 plugin.portrait）。
import { BOSS_UNIT_BY_KEY } from '../../config/bosses.js';
import { ROLE_BY_KEY } from '../../config/catalog.js';
import { createBallSnapshot } from '../../protocol/snapshot.js';
import { ROLE_PALETTE, getRolePalette } from '../design/palette.js';
import { DEFAULT_VISUAL_FLAGS } from '../design/visual-flags.js';
import { RoleVisualRegistry } from '../roles/index.js';
import { recolorSprites, withRecolor } from './recolor.js';
import { SpriteCache } from './sprites.js';

/** 肖像逻辑画布边长；plugin.portrait 的缩放与偏移以此为准。 */
export const PORTRAIT_SIZE = 320;
const DEFAULT_PORTRAIT_TRANSFORM = Object.freeze({
  scale: 2.88,
  offsetX: 160,
  offsetY: 160,
});

function defaultCreateCanvas(root) {
  const doc = root ?? globalThis.document;
  if (!doc || typeof doc.createElement !== 'function') return null;
  const canvas = doc.createElement('canvas');
  if (!canvas) return null;
  canvas.width = PORTRAIT_SIZE;
  canvas.height = PORTRAIT_SIZE;
  return canvas;
}

const metaOf = (roleKey) => ROLE_BY_KEY[roleKey] ?? BOSS_UNIT_BY_KEY[roleKey];

/**
 * 在 ctx 当前变换下绘制一张 PORTRAIT_SIZE 见方的角色肖像。
 * rolePalette 可换成重复席位的配色。
 */
export function drawPortrait(ctx, { roleKey, registry, palette, sprites, time = 0, rolePalette = palette[roleKey] ?? getRolePalette(roleKey) }) {
  const meta = metaOf(roleKey);
  const plugin = registry.get(roleKey);
  const { scale, offsetX, offsetY } = { ...DEFAULT_PORTRAIT_TRANSFORM, ...plugin.portrait };
  const ball = createBallSnapshot({
    id: 1,
    slotIndex: 0,
    roleKey,
    factionId: 'f0',
    alive: true,
    x: 0,
    y: 0,
    radius: meta.radius,
    hp: meta.hp ?? 1,
    maxHp: meta.hp ?? 1,
  });

  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);
  const frame = {
    ball,
    snapshot: {
      tick: 0,
      elapsed: 0,
      width: PORTRAIT_SIZE,
      height: PORTRAIT_SIZE,
      mode: 'ready',
      balls: [ball],
      entities: {},
    },
    palette,
    rolePalette,
    time,
    angle: 0,
    vfx: null,
    sprites: recolorSprites(sprites, rolePalette.recolor),
    visualFlags: DEFAULT_VISUAL_FLAGS,
    isPortrait: true,
  };
  withRecolor(ctx, rolePalette.recolor, () => plugin.drawBody(ctx, frame));
  ctx.restore();
}

export class PortraitCache {
  constructor({
    registry = RoleVisualRegistry,
    palette = ROLE_PALETTE,
    sprites,
    root = null,
    createCanvas,
  } = {}) {
    this.registry = registry;
    this.palette = palette;
    this.sprites = sprites ?? new SpriteCache();
    this.root = root;
    this._createCanvas = createCanvas ?? (() => defaultCreateCanvas(this.root));
    this._cache = new Map();
  }

  has(roleKey) {
    return this._cache.has(roleKey);
  }

  /** rolePalette 缺省为角色原色；重复席位传入自己的配色，各自缓存。 */
  getDataUrl(roleKey, rolePalette = this.palette[roleKey] ?? getRolePalette(roleKey)) {
    const cacheKey = rolePalette?.recolor ? rolePalette : roleKey;
    if (this._cache.has(cacheKey)) return this._cache.get(cacheKey);

    const meta = metaOf(roleKey);
    const plugin = this.registry?.get?.(roleKey);
    if (!meta || !plugin) return '';

    const canvas = this._createCanvas(PORTRAIT_SIZE, PORTRAIT_SIZE);
    if (!canvas) return '';
    canvas.width = PORTRAIT_SIZE;
    canvas.height = PORTRAIT_SIZE;

    const ctx = canvas.getContext?.('2d');
    if (ctx) {
      drawPortrait(ctx, { roleKey, registry: this.registry, palette: this.palette, sprites: this.sprites, rolePalette });
    }

    const url = typeof canvas.toDataURL === 'function' ? canvas.toDataURL() : '';
    this._cache.set(cacheKey, url);
    return url;
  }

  getImgHtml(roleKey, rolePalette) {
    const src = this.getDataUrl(roleKey, rolePalette);
    return `<img class="art" alt="" src="${src}">`;
  }

  clear() {
    this._cache.clear();
  }
}
