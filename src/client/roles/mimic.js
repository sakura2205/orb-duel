import { chime, tone } from '../audio/voices.js';
import { ROLE_BY_KEY } from '../../config/catalog.js';
import { ROLE_PALETTE, getRolePalette } from '../design/palette.js';
import { circle, ring, poly } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';
import { withRecolor } from '../render/recolor.js';

// 仅对纯白/银/灰等低饱和度角色用 sepia 着色；其余彩色角色（寄生体、炼金术士、爆破手、缝魂师等）
// 直接使用高饱和 hue-rotate(165deg)，既能让所有召唤物与弹体鲜明变色，又能保留炼金红/蓝/金三色药剂之间的清晰区分。
const ACHROMATIC_ROLES = new Set(['origami', 'gladiator', 'rock', 'ghost', 'mirror']);
const PURPLE_PINK_ROLES = new Set(['stitch', 'gravity', 'portal', 'poison', 'charm', 'bubble']);
// 图形数量多的角色先整层画到离屏画布，再统一染色一次；逐个图形过滤镜会严重掉帧。
const LAYERED_ROLES = new Set(['tetro', 'sweeper', 'firework', 'snake', 'cue', 'paint', 'chef', 'drum', 'snow', 'weather',
  'train', 'cat', 'doll', 'frog', 'spider']);
const L3A_ONLY_ROLES = new Set(['builder', 'split', 'mirror', 'hive']);

function mimicProjectileFilter(copiedKey) {
  if (ACHROMATIC_ROLES.has(copiedKey)) {
    return 'sepia(0.85) hue-rotate(240deg) saturate(2.8) brightness(1.05)';
  }
  return 'hue-rotate(165deg) saturate(1.35)';
}

function buildCopiedContext(frame) {
  const ball = frame?.ball;
  const copiedKey = ball?.telemetry?.copiedKey ?? ball?.roleState?.copiedKey ?? null;
  const subState = ball?.roleState?.subState;
  if (!copiedKey || !subState) return null;
  const copiedPlugin = frame?.registry?.get?.(copiedKey);
  if (!copiedPlugin) return null;
  const proxyBall = {
    ...ball,
    roleKey: copiedKey,
    roleState: subState,
    telemetry: ball.telemetry?.copied ?? { kind: copiedKey, ...subState },
  };
  const proxyFrame = {
    ...frame,
    ball: proxyBall,
    rolePalette: getRolePalette(copiedKey) ?? frame.rolePalette,
  };
  return { copiedKey, copiedPlugin, proxyFrame };
}

let tintLayer = null;

/** 与主画布同尺寸、同变换的离屏图层；无 OffscreenCanvas 的环境返回 null。 */
function acquireTintLayer(ctx) {
  if (typeof OffscreenCanvas !== 'function' || !ctx.canvas) return null;
  const { width, height } = ctx.canvas;
  if (tintLayer?.canvas.width !== width || tintLayer.canvas.height !== height) {
    tintLayer = new OffscreenCanvas(width, height).getContext('2d');
  }
  tintLayer.resetTransform();
  tintLayer.clearRect(0, 0, width, height);
  tintLayer.setTransform(ctx.getTransform());
  return tintLayer;
}

function drawTintedLayer(ctx, layer, filter, draw) {
  draw(layer);
  ctx.save();
  ctx.resetTransform();
  ctx.filter = filter;
  ctx.drawImage(layer.canvas, 0, 0);
  ctx.restore();
}

function delegateVisual(ctx, frame, hook, { tint = true } = {}) {
  const info = buildCopiedContext(frame);
  if (!info || !info.copiedPlugin[hook]) return false;
  const useFilter = tint && typeof ctx === 'object' && ctx !== null && 'filter' in ctx;
  const draw = (target) => info.copiedPlugin[hook](target, info.proxyFrame);
  const layer = useFilter && LAYERED_ROLES.has(info.copiedKey) ? acquireTintLayer(ctx) : null;
  if (layer) {
    const recolored = (target) => withRecolor(target, frame.rolePalette?.recolor, () => draw(target));
    drawTintedLayer(ctx, layer, mimicProjectileFilter(info.copiedKey), recolored);
    return true;
  }
  ctx.save();
  const prevFilter = useFilter ? ctx.filter : null;
  if (useFilter) {
    ctx.filter = mimicProjectileFilter(info.copiedKey);
  }
  try {
    draw(ctx);
  } finally {
    if (useFilter) {
      ctx.filter = prevFilter ?? 'none';
    }
    ctx.restore();
  }
  return true;
}

export const plugin = Object.freeze({
  roleKey: 'mimic',
  palette: ROLE_PALETTE.mimic,
  portrait: Object.freeze({ scale: 2.72, offsetX: 160, offsetY: 166 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(540, 820, 0.11, 0.075, 'triangle')]),
    skills: Object.freeze({
      'mimic_copy:copy': Object.freeze([
        ...chime([523, 740, 587, 880], { step: 0.05, len: 0.1, vol: 0.09, type: 'triangle' }),
      ]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    if (t?.copiedKey) {
      const name = ROLE_BY_KEY[t.copiedKey]?.name ?? t.copiedKey;
      const formSec = ((t.copyTicksRemaining ?? 0) / 120).toFixed(1);
      const skillTicks = Math.max(0, t.castTicksRemaining ?? 0);
      const cdPart = skillTicks > 0 ? ' · 冷却 ' + (skillTicks / 120).toFixed(1) + '秒' : '';
      return '模仿·' + name + ' ' + formSec + '秒' + cdPart;
    }
    return '变身 ' + Math.ceil((t?.castTicksRemaining ?? 0) / 120) + ' 秒';
  },
  drawBody(ctx, frame) {
    const ball = frame.ball;
    const t = frame.time ?? 0;
    const sway = Math.sin(t * 5) * 2.5;
    const copied = buildCopiedContext(frame);

    // 变身后直接委托绘制目标角色的完整外观与武器！
    if (copied?.copiedPlugin?.drawBody) {
      copied.copiedPlugin.drawBody(ctx, copied.proxyFrame);

      // 叠加轻盈的模仿者幻彩虚线光环与顶部迷你假面徽记，便于观战区分本体与原主
      const ringColor = PURPLE_PINK_ROLES.has(copied.copiedKey) ? '#5cf2ff' : '#d699ff';
      ctx.save();
      ctx.rotate(t * 2.4);
      ctx.setLineDash([7, 7]);
      ring(ctx, 0, 0, 38, ringColor, 2.5);
      ctx.setLineDash([]);
      ctx.restore();

      ctx.save();
      ctx.translate(22, -26 + sway * 0.6);
      poly(ctx, '#f2f0ff', -9, -5, 0, -7, 0, 5, -7, 3);
      poly(ctx, ringColor, 0, -7, 9, -5, 7, 3, 0, 5);
      circle(ctx, -3.5, -1, 1.4, '#171326');
      circle(ctx, 3.5, -1, 1.4, '#171326');
      ctx.restore();
      return;
    }

    // 未变身时显示模仿者本体：暗银虹彩外环 + 悬空双面戏剧假面 + 菱镜耳翼
    const copiedAccent = '#c299ff';
    ctx.save();
    ctx.rotate(t * 2.5);
    ctx.setLineDash([8, 6]);
    ring(ctx, 0, 0, 36, copiedAccent, 3);
    ctx.setLineDash([]);
    ctx.restore();

    ctx.save();
    ctx.translate(0, -35 + sway);
    poly(ctx, '#f2f0ff', -16, -9, 0, -12, 0, 9, -13, 5);
    poly(ctx, copiedAccent, 0, -12, 16, -9, 13, 5, 0, 9);
    circle(ctx, -6, -2, 2.3, '#171326');
    circle(ctx, 6, -2, 2.3, '#171326');
    ctx.restore();

    for (const side of [-1, 1]) {
      poly(ctx, copiedAccent, side * 26, -7, side * 39, 0, side * 26, 7);
      poly(ctx, '#ffffffbb', side * 28, -3, side * 35, 0, side * 28, 3);
    }

    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, frame) {
    delegateVisual(ctx, frame, 'drawUnderlay', { tint: true });
  },
  drawEntity(ctx, frame) {
    const copiedKey = frame?.ball?.telemetry?.copiedKey ?? frame?.ball?.roleState?.copiedKey ?? null;
    if (!copiedKey) return;
    // 防止非 L3a 角色（如寄生体、缝魂师、泡泡师等）在 L3a 和 L4 被重复绘制两次
    if (frame?.layer === 'L3a' && !L3A_ONLY_ROLES.has(copiedKey)) return;
    delegateVisual(ctx, frame, 'drawEntity', { tint: true });
  },
  drawForeground(ctx, frame) {
    delegateVisual(ctx, frame, 'drawForeground', { tint: true });
  },
  drawOverlay(ctx, frame) {
    delegateVisual(ctx, frame, 'drawOverlay', { tint: true });
  },
});

export default plugin;
