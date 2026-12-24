import { ROLE_BY_KEY } from '../../config/catalog.js';
import { ROLE_PALETTE, getRolePalette } from '../design/palette.js';
import { circle, ring, poly } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

function delegateVisual(ctx, frame, hook) {
  const ball = frame?.ball;
  const copiedKey = ball?.telemetry?.copiedKey ?? ball?.roleState?.copiedKey ?? null;
  const subState = ball?.roleState?.subState;
  if (!copiedKey || !subState) return;
  const copiedPlugin = frame?.registry?.get?.(copiedKey);
  if (!copiedPlugin?.[hook]) return;
  const proxyBall = {
    ...ball,
    roleKey: copiedKey,
    roleState: subState,
  };
  copiedPlugin[hook](ctx, {
    ...frame,
    ball: proxyBall,
    rolePalette: getRolePalette(copiedKey) ?? frame.rolePalette,
  });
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
      return '模仿·' + name + ' ' + ((t.copyTicksRemaining ?? 0) / 120).toFixed(1) + ' 秒';
    }
    return '变身 ' + Math.ceil((t?.castTicksRemaining ?? 0) / 120) + ' 秒';
  },
  drawBody(ctx, frame) {
    const ball = frame.ball;
    const t = frame.time ?? 0;
    const copiedKey = ball?.telemetry?.copiedKey ?? ball?.roleState?.copiedKey ?? null;
    const copiedAccent = copiedKey ? (getRolePalette(copiedKey)?.accent ?? '#c299ff') : '#c299ff';
    const sway = Math.sin(t * 5) * 2.5;

    // 动态虹彩外环：模仿谁就实时染上对方的特征色！
    ctx.save();
    ctx.rotate(t * 2.5);
    ctx.setLineDash([8, 6]);
    ring(ctx, 0, 0, 36, copiedAccent, 3);
    ctx.setLineDash([]);
    ctx.restore();

    // 悬空百变双面戏剧假面（左白右染模仿色）
    ctx.save();
    ctx.translate(0, -35 + sway);
    poly(ctx, '#f2f0ff', -16, -9, 0, -12, 0, 9, -13, 5);
    poly(ctx, copiedAccent, 0, -12, 16, -9, 13, 5, 0, 9);
    circle(ctx, -6, -2, 2.3, '#171326');
    circle(ctx, 6, -2, 2.3, '#171326');
    ctx.restore();

    // 两侧虹彩菱镜耳翼
    for (const side of [-1, 1]) {
      poly(ctx, copiedAccent, side * 26, -7, side * 39, 0, side * 26, 7);
      poly(ctx, '#ffffffbb', side * 28, -3, side * 35, 0, side * 28, 3);
    }

    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    if (copiedKey) {
      ring(ctx, 0, 0, 26, copiedAccent, 3.5);
    }
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, frame) {
    delegateVisual(ctx, frame, 'drawUnderlay');
  },
  drawEntity(ctx, frame) {
    delegateVisual(ctx, frame, 'drawEntity');
  },
  drawForeground(ctx, frame) {
    delegateVisual(ctx, frame, 'drawForeground');
  },
  drawOverlay(ctx, frame) {
    delegateVisual(ctx, frame, 'drawOverlay');
  },
});

export default plugin;
