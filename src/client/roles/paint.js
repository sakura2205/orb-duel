import { noise, tone } from '../audio/voices.js';
import { TICK_HZ } from '../../config/constants.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, line, poly, TAU } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const COLORS = Object.freeze(['#ff5d73', '#ffc145', '#3ddc97', '#4aa8ff', '#b26bff']);
/** 颜料只铺淡淡一层，地形要能看清。 */
const PAINT_ALPHA = 0.2;
const WET_ALPHA = 0.36;
const SPREAD_TICKS = 14;
const FLAKE_TICKS = 60;
const BLOB_POINTS = 20;
const BLOB_WOBBLE = 0.12;

/** 把一滩颜料的不规则轮廓接到当前路径；形状由编号决定，每帧一致。 */
function traceBlob(ctx, { x, y, shape }, r) {
  const points = Array.from({ length: BLOB_POINTS }, (_, i) => {
    const a = (i / BLOB_POINTS) * TAU;
    const reach = r * (1 - BLOB_WOBBLE + BLOB_WOBBLE * (Math.sin(a * 3 + shape) + Math.sin(a * 5 + shape * 1.7)) / 2);
    return [x + Math.cos(a) * reach, y + Math.sin(a) * reach];
  });
  // 以相邻两点的中点为端点走二次曲线，轮廓圆滑没有折角。
  let [px, py] = points[BLOB_POINTS - 1];
  ctx.moveTo((px + points[0][0]) / 2, (py + points[0][1]) / 2);
  for (let i = 0; i < BLOB_POINTS; i++) {
    [px, py] = points[i];
    const [nx, ny] = points[(i + 1) % BLOB_POINTS];
    ctx.quadraticCurveTo(px, py, (px + nx) / 2, (py + ny) / 2);
  }
}

/** 同色的颜料合成一条路径只填一次，重叠处不会越叠越深。 */
function fillSplats(ctx, splats, radiusOf) {
  for (const [color, fill] of COLORS.entries()) {
    ctx.beginPath();
    for (const splat of splats) if (splat.color === color) traceBlob(ctx, splat, radiusOf(splat));
    ctx.fillStyle = fill;
    ctx.fill();
  }
}

export const plugin = Object.freeze({
  roleKey: 'paint',
  palette: ROLE_PALETTE.paint,
  portrait: Object.freeze({ scale: 2.5, offsetX: 160, offsetY: 168 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(380, 240, 0.1, 0.07)]),
    skills: Object.freeze({
      'paint_splat:splash': Object.freeze([noise(900, 2600, 0.16, 0.09), tone(300, 540, 0.1, 0.06)]),
      'paint_splat:splat': Object.freeze([noise(1500, 420, 0.09, 0.07), tone(260, 130, 0.08, 0.06)]),
      'paint_splat:full': Object.freeze([tone(440, 660, 0.3, 0.06), tone(554, 830, 0.3, 0.05)]),
      'paint_splat:dry': Object.freeze([
        noise(5200, 2200, 0.35, 0.12),
        tone(330, 110, 0.3, 0.12, 'triangle'),
        noise(3600, 2400, 0.05, 0.1, 0.18),
      ]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '涂满 ' + (t?.fillPercent ?? 0) + '% · 泼彩 ' + Math.ceil((t?.castTicksRemaining ?? 0) / TICK_HZ) + ' 秒';
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    // 背后斜插一支画笔，球侧挂着几滴颜料。
    ctx.save();
    ctx.rotate(0.6 + Math.sin(t * 2) * 0.06);
    line(ctx, 0, 20, 0, -42, '#c98d4e', 5);
    line(ctx, 0, -38, 0, -44, '#cfd6e0', 8);
    poly(ctx, COLORS[3], -5, -44, 5, -44, 3, -54, 0, -60, -4, -53);
    ctx.restore();
    for (let i = 0; i < 5; i++) {
      const angle = 0.5 + i * 0.55;
      const drip = 33 + Math.sin(t * 2.2 + i * 1.3) * 3;
      circle(ctx, Math.cos(angle) * drip, Math.sin(angle) * drip, 5.5 - (i % 2) * 1.6, COLORS[i]);
    }
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball, snapshot }) {
    const { splats = [], flakes = [], driedAt = 0, dryAt = null } = ball.roleState;
    const { tick } = snapshot;
    ctx.save();
    // 即将风干时整片颜料一明一暗，提醒敌人离开。
    ctx.globalAlpha = dryAt !== null && tick % 24 < 12 ? WET_ALPHA : PAINT_ALPHA;
    fillSplats(ctx, splats, (splat) => splat.r * Math.min(1, 0.3 + (0.7 * (tick - splat.born)) / SPREAD_TICKS));
    if (flakes.length) {
      const p = Math.min(1, (tick - driedAt) / FLAKE_TICKS);
      ctx.globalAlpha = 0.6 * (1 - p);
      fillSplats(ctx, flakes, (flake) => flake.r * (1 - p * 0.5));
    }
    ctx.restore();
  },
  drawEntity(ctx, { ball }) {
    for (const glob of ball.roleState.globs ?? []) {
      line(ctx, glob.x - glob.vx * 0.05, glob.y - glob.vy * 0.05, glob.x, glob.y, COLORS[glob.color], 8);
      circle(ctx, glob.x, glob.y, 9, COLORS[glob.color]);
      circle(ctx, glob.x - 3, glob.y - 3, 2.4, '#ffffffc0');
    }
  },
});

export default plugin;
