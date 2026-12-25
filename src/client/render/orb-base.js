// 球体公共外壳、光晕、内盘、护盾环、可选实验视觉钩子与高对比生命数字绘制。
import { BALL_RADIUS } from '../../config/constants.js';
import { getRolePalette } from '../design/palette.js';
import { DEFAULT_VISUAL_FLAGS } from '../design/visual-flags.js';
import { circle, ring, label } from './primitives.js';

function resolveRolePalette(frame) {
  if (frame?.rolePalette?.bodyFill) return frame.rolePalette;
  if (frame?.palette?.bodyFill) return frame.palette;
  const key = frame?.ball?.roleKey;
  if (key && frame?.palette?.[key]?.bodyFill) return frame.palette[key];
  return getRolePalette(key);
}

export function drawOrbShell(ctx, frame, opts = {}) {
  const ball = frame?.ball;
  if (!ball) return;

  const rolePalette = resolveRolePalette(frame);
  const r = ball.radius || BALL_RADIUS;
  const sprites = frame?.sprites;
  const visualFlags = frame?.visualFlags ?? DEFAULT_VISUAL_FLAGS;
  const vfx = frame?.vfx;

  const glowColor = opts.glowColor ?? rolePalette.accent;
  const glowBlur = opts.glowBlur ?? (ball.status?.grappleTargetId != null ? 36 : 17);
  const glowRadius = opts.glowRadius ?? r + glowBlur;
  const glowAlpha = opts.glowAlpha ?? 1;
  if (sprites?.drawGlow && glowAlpha > 0) {
    sprites.drawGlow(ctx, 0, 0, glowRadius, glowColor, glowAlpha);
  }

  const bodyFill = opts.bodyFill ?? rolePalette.bodyFill;
  circle(ctx, 0, 0, r, bodyFill);

  if (opts.useGoldFace && sprites?.getGoldFaceGradient) {
    circle(ctx, 0, 0, r, sprites.getGoldFaceGradient(ctx, r));
  } else {
    const innerFill = opts.innerFace === false ? null : (opts.innerFace ?? rolePalette.innerFace);
    if (innerFill) {
      const innerRadius = opts.innerRadius ?? 25;
      circle(ctx, 0, 0, innerRadius, innerFill);
      if (opts.innerRing) {
        ring(ctx, 0, 0, opts.innerRingRadius ?? 23, rolePalette.accent, 1);
      }
    }
  }

  if (opts.expansionShieldRing && ball.shield > 0) {
    ring(ctx, 0, 0, 34, '#ffd888', 4);
  }

  if (visualFlags.hitFlash && vfx?.getHitFlash) {
    const flash = vfx.getHitFlash(ball.id);
    if (flash > 0) {
      ctx.save();
      ctx.globalAlpha *= Math.min(1, flash) * 0.65;
      circle(ctx, 0, 0, r, '#ffffff');
      ctx.restore();
    }
  }

  if (visualFlags.duplicateSeatBadge && frame.duplicateSeat) {
    ctx.save();
    const bx = r * 0.74;
    const by = -r * 0.74;
    circle(ctx, bx, by, 9, '#0b0c10');
    ring(ctx, bx, by, 9, rolePalette.accent, 1.5);
    label(ctx, String((ball.slotIndex ?? 0) + 1), bx, by + 0.5, '#ffffff', 11);
    ctx.restore();
  }
}

export function drawOrbHp(ctx, frame, opts = {}) {
  const ball = frame?.ball;
  if (!ball) return;

  const rolePalette = resolveRolePalette(frame);
  const ink = opts.hpInk ?? rolePalette.hpInk ?? '#ffffff';
  const needStroke = Boolean(rolePalette.needsHpStroke || opts.forceStroke);
  if (frame.drawFace) {
    frame.drawFace(ctx, ink);
    return;
  }
  label(
    ctx,
    String(Math.round(ball.hp)),
    0,
    1,
    ink,
    21,
    needStroke ? { strokeColor: '#0b0c10', strokeWidth: 1.8 } : undefined,
  );
}
