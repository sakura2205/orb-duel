import { ROLE_BY_KEY } from '../../config/catalog.js';
import { ROLE_PALETTE, getRolePalette } from '../design/palette.js';
import { circle, ring, poly } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

// 本身已偏紫/粉的角色，其模仿弹体与召唤物改染为醒目的全息霓虹青；其余角色统一染为全息霓虹幻紫。
const PURPLE_PINK_ROLES = new Set(['stitch', 'gravity', 'portal', 'poison', 'charm', 'bubble']);

function mimicProjectileFilter(copiedKey) {
  return PURPLE_PINK_ROLES.has(copiedKey)
    ? 'sepia(0.85) hue-rotate(135deg) saturate(2.8) brightness(1.08)'
    : 'sepia(0.85) hue-rotate(250deg) saturate(2.7) brightness(1.08)';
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
    telemetry: { kind: copiedKey, ...subState },
  };
  const proxyFrame = {
    ...frame,
    ball: proxyBall,
    rolePalette: getRolePalette(copiedKey) ?? frame.rolePalette,
  };
  return { copiedKey, copiedPlugin, proxyFrame };
}

function delegateVisual(ctx, frame, hook, { tint = true } = {}) {
  const info = buildCopiedContext(frame);
  if (!info || !info.copiedPlugin[hook]) return false;
  const useFilter = tint && typeof ctx === 'object' && ctx !== null && 'filter' in ctx;
  ctx.save();
  const prevFilter = useFilter ? ctx.filter : null;
  if (useFilter) {
    ctx.filter = mimicProjectileFilter(info.copiedKey);
  }
  try {
    info.copiedPlugin[hook](ctx, info.proxyFrame);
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
    bounce: Object.freeze([Object.freeze({ from: 540, to: 820, len: 0.11, vol: 0.075, type: 'triangle' })]),
    cast: Object.freeze({ baseHz: 460, mult: 1.9, waveform: 'triangle' }),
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
