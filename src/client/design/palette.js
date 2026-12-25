// Derived visual palette & WCAG 2.1 contrast utilities (pure presentation layer).
import { BOSS_UNIT_BY_KEY } from '../../config/bosses.js';
import { ROLE_CATALOG } from '../../config/catalog.js';

export const DARK_SURFACES = Object.freeze(['#111215', '#15161a', '#16171c', '#18191f']);

const NAMED_COLORS = Object.freeze({
  white: '#ffffff',
  black: '#000000',
});

const BASE_BODY_FILLS = Object.freeze({
  sword: '#ffffff',
  vampire: '#ff3449',
  portal: '#8e35ec',
  shield: '#ee7017',
  garden: '#13884b',
  frost: '#1777ed',
  lightning: '#ffe435',
  charm: '#e4388c',
  gravity: '#c4d3fa',
  wind: '#35f6e4',
  rock: '#91542f',
  magnet: '#636b77',
  time: '#ffbf38',
});

const EXPANSION_INNER_FACES = Object.freeze([
  '#c43112',
  '#874500',
  '#476d87',
  '#9928ac',
  '#377513',
  '#1643a5',
  '#5a2491',
  '#936340',
  '#820722',
  '#997025',
  '#0e38ad',
  '#195353',
]);

/**
 * Parse a hex or basic named CSS color into { r, g, b } channels in [0, 255].
 * @param {string | { r: number, g: number, b: number }} color
 * @returns {{ r: number, g: number, b: number }}
 */
export function parseColor(color) {
  if (color && typeof color === 'object' && 'r' in color && 'g' in color && 'b' in color) {
    return {
      r: Math.max(0, Math.min(255, Math.round(color.r))),
      g: Math.max(0, Math.min(255, Math.round(color.g))),
      b: Math.max(0, Math.min(255, Math.round(color.b))),
    };
  }
  const raw = String(color ?? '').trim().toLowerCase();
  const hex = NAMED_COLORS[raw] ?? raw;
  if (!hex.startsWith('#')) {
    throw new RangeError(`Unsupported color value: ${color}`);
  }
  const body = hex.slice(1);
  if (body.length === 3 || body.length === 4) {
    return {
      r: parseInt(body[0] + body[0], 16),
      g: parseInt(body[1] + body[1], 16),
      b: parseInt(body[2] + body[2], 16),
    };
  }
  if (body.length === 6 || body.length === 8) {
    return {
      r: parseInt(body.slice(0, 2), 16),
      g: parseInt(body.slice(2, 4), 16),
      b: parseInt(body.slice(4, 6), 16),
    };
  }
  throw new RangeError(`Unsupported hex color: ${color}`);
}

function toHex({ r, g, b }) {
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

function mixHex(colorA, colorB, weightA) {
  const a = parseColor(colorA);
  const b = parseColor(colorB);
  const w = Math.max(0, Math.min(1, weightA));
  return toHex({
    r: a.r * w + b.r * (1 - w),
    g: a.g * w + b.g * (1 - w),
    b: a.b * w + b.b * (1 - w),
  });
}

function linearize(channel) {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/**
 * WCAG 2.1 relative luminance in [0, 1].
 * @param {string | { r: number, g: number, b: number }} color
 * @returns {number}
 */
export function relativeLuminance(color) {
  const { r, g, b } = parseColor(color);
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/**
 * WCAG 2.1 contrast ratio in [1, 21].
 * @param {string | { r: number, g: number, b: number }} fg
 * @param {string | { r: number, g: number, b: number }} bg
 * @returns {number}
 */
export function contrastRatio(fg, bg) {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const light = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * Pick crisp orb HP ink ('#111216' for high-luminance orbs, '#ffffff' for mid/dark orbs)
 * preserving v0.1.0-baseline ink polarity while flagging mid-tone orbs for outline stroke.
 * @param {string | { r: number, g: number, b: number }} bgColor
 * @returns {'#111216' | '#ffffff'}
 */
export function pickContrastInk(bgColor) {
  return relativeLuminance(bgColor) > 0.4 ? '#111216' : '#ffffff';
}

/**
 * Lift a role accent color toward white just enough to meet WCAG AA contrast
 * against all target dark UI surfaces (including the 18%-tinted card surface when using defaults).
 * @param {string} hex
 * @param {readonly string[] | null} [surfaces=null]
 * @param {number} [minRatio=4.5]
 * @returns {string}
 */
export function ensureReadableOnDark(hex, surfaces = null, minRatio = 4.5) {
  const base = toHex(parseColor(hex));
  const evalMinRatio = (candidate) => {
    const targets = surfaces
      ? surfaces
      : [...DARK_SURFACES, mixHex(base, '#16171c', 0.18), mixHex(candidate, '#16171c', 0.18)];
    let lowest = Infinity;
    for (const surface of targets) {
      const ratio = contrastRatio(candidate, surface);
      if (ratio < lowest) lowest = ratio;
    }
    return lowest;
  };

  if (evalMinRatio(base) >= minRatio) return base;

  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    const candidate = mixHex('#ffffff', base, mid);
    if (evalMinRatio(candidate) >= minRatio) {
      hi = mid;
    } else {
      lo = mid;
    }
  }

  let lifted = mixHex('#ffffff', base, hi);
  let step = hi;
  while (evalMinRatio(lifted) < minRatio && step < 1) {
    step = Math.min(1, step + 0.004);
    lifted = mixHex('#ffffff', base, step);
  }
  return lifted;
}

const paletteEntries = {};
for (const meta of ROLE_CATALOG) {
  const accent = toHex(parseColor(meta.color));
  const bodyFill = meta.legacyId < 13 ? BASE_BODY_FILLS[meta.key] : accent;
  const innerFace =
    meta.key === 'gravity'
      ? '#04050b'
      : meta.legacyId >= 13
        ? EXPANSION_INNER_FACES[meta.legacyId - 13]
        : null;
  const hpSurface = innerFace ?? bodyFill;
  const hpInk = pickContrastInk(hpSurface);
  const needsHpStroke = contrastRatio(hpInk, hpSurface) < 4.5 || meta.key === 'ghost';
  const uiText = ensureReadableOnDark(accent);

  paletteEntries[meta.key] = Object.freeze({
    roleKey: meta.key,
    accent,
    bodyFill,
    innerFace,
    hpInk,
    uiText,
    needsHpStroke,
  });
}

export const ROLE_PALETTE = Object.freeze(paletteEntries);

/** BOSS 一方的配色，与角色同结构；同种随从不换色。 */
export const BOSS_PALETTE = Object.freeze(Object.fromEntries(
  Object.values(BOSS_UNIT_BY_KEY).map(({ key, color }) => [key, Object.freeze({
    roleKey: key,
    accent: color,
    bodyFill: '#3b2420',
    innerFace: null,
    hpInk: '#ffffff',
    uiText: ensureReadableOnDark(color),
    needsHpStroke: true,
  })]),
));

/**
 * Look up the frozen visual palette entry for a role key.
 * @param {string} roleKey
 * @returns {Readonly<{
 *   roleKey: string,
 *   accent: string,
 *   bodyFill: string,
 *   innerFace: string | null,
 *   hpInk: '#111216' | '#ffffff',
 *   uiText: string,
 *   needsHpStroke: boolean
 * }> | undefined}
 */
export function getRolePalette(roleKey) {
  return ROLE_PALETTE[roleKey] ?? BOSS_PALETTE[roleKey];
}

/** 同一角色第 2～8 次出场时的色相偏移，相邻两次尽量拉开。 */
const VARIANT_HUES = Object.freeze([180, 90, 270, 45, 225, 135, 315]);
const HEX_COLOR_RE = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** 色彩跨度低于此值的球体转色相看不出区别，改为整体染色。 */
const PALE_CHROMA = 70;
const PALE_TINT = '#2e9aff';

/** 保持亮度的色相旋转（与 CSS hue-rotate 同一矩阵），数字与底色的对比不会反转。 */
function rotateHue(color, degrees) {
  const { r, g, b } = parseColor(color);
  const cos = Math.cos((degrees * Math.PI) / 180);
  const sin = Math.sin((degrees * Math.PI) / 180);
  return toHex({
    r: r * (0.213 + cos * 0.787 - sin * 0.213) + g * (0.715 - cos * 0.715 - sin * 0.715) + b * (0.072 - cos * 0.072 + sin * 0.928),
    g: r * (0.213 - cos * 0.213 + sin * 0.143) + g * (0.715 + cos * 0.285 + sin * 0.14) + b * (0.072 - cos * 0.072 - sin * 0.283),
    b: r * (0.213 - cos * 0.213 - sin * 0.787) + g * (0.715 - cos * 0.715 + sin * 0.715) + b * (0.072 + cos * 0.928 + sin * 0.072),
  });
}

function isPale(color) {
  const { r, g, b } = parseColor(color);
  return Math.max(r, g, b) - Math.min(r, g, b) < PALE_CHROMA;
}

function createVariant(base, ordinal) {
  const degrees = VARIANT_HUES[(ordinal - 1) % VARIANT_HUES.length];
  const tint = rotateHue(PALE_TINT, degrees);
  const paleBody = isPale(base.bodyFill) ? base.bodyFill : null;
  const shift = (color) =>
    color === paleBody ? mixHex(tint, color, 0.55) : rotateHue(color, degrees);

  const accent = isPale(base.accent) ? mixHex(tint, base.accent, 0.55) : rotateHue(base.accent, degrees);
  const bodyFill = shift(base.bodyFill);
  const innerFace = base.innerFace && shift(base.innerFace);
  const hpInk = pickContrastInk(innerFace ?? bodyFill);
  const uiText = ensureReadableOnDark(accent);

  // 本配色自己的颜色已经换过色，再次经过时保持不变。
  const cache = new Map([accent, bodyFill, innerFace, hpInk, uiText].map((color) => [color, color]));
  const recolor = (value) => {
    if (typeof value !== 'string') return value;
    let mapped = cache.get(value);
    if (mapped === undefined) {
      const hex = NAMED_COLORS[value] ?? value;
      const alpha = hex.length === 5 ? hex[4] + hex[4] : hex.length === 9 ? hex.slice(7) : '';
      mapped = HEX_COLOR_RE.test(hex) ? shift(toHex(parseColor(hex))) + alpha : value;
      cache.set(value, mapped);
    }
    return mapped;
  };

  return Object.freeze({
    ...base,
    accent,
    bodyFill,
    innerFace,
    hpInk,
    uiText,
    needsHpStroke: base.needsHpStroke || contrastRatio(hpInk, innerFace ?? bodyFill) < 4.5,
    recolor,
  });
}

const variantCache = new Map();

/**
 * 按出场顺序为每个席位取配色：同一角色第一次出场用原色，之后每次换一种颜色。
 * 换色后的配色带 `recolor(color)`，供渲染层把角色插件里的固定颜色一并换掉。
 * @param {readonly string[]} roleKeys
 */
export function getSeatPalettes(roleKeys) {
  const seen = new Map();
  return roleKeys.map((roleKey) => {
    const base = getRolePalette(roleKey);
    const ordinal = seen.get(roleKey) ?? 0;
    seen.set(roleKey, ordinal + 1);
    if (!base || ordinal === 0 || BOSS_PALETTE[roleKey]) return base;
    const key = `${roleKey}:${ordinal}`;
    if (!variantCache.has(key)) variantCache.set(key, createVariant(base, ordinal));
    return variantCache.get(key);
  });
}
