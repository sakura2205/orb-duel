import { chime, noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, line, linePt } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const NET_WARN_TICKS = 60;
const SNAP_TICKS = 24;
const FULL_STRENGTH = 5;
const SILK = '#e9e4f5';
const WEB_RINGS = Object.freeze([0.35, 0.68]);

/** 丝越旧越细；还没落脚的那根从锚点一直连到自己。 */
function drawThread(ctx, { a, b, strength }) {
  ctx.globalAlpha = 0.3 + (0.45 * strength) / FULL_STRENGTH;
  linePt(ctx, a, b, SILK, 1 + (1.6 * strength) / FULL_STRENGTH);
  circle(ctx, a.x, a.y, 3.5, SILK);
  circle(ctx, b.x, b.y, 3.5, SILK);
}

function tracePolygon(ctx, points, scale, center) {
  ctx.beginPath();
  points.forEach(({ x, y }, i) => {
    ctx[i ? 'lineTo' : 'moveTo'](center.x + (x - center.x) * scale, center.y + (y - center.y) * scale);
  });
  ctx.closePath();
}

/** 围成的网：预警时逐渐变亮，收网时猛地向中心收拢。 */
function drawNet(ctx, { points, born }, tick) {
  const age = tick - born;
  const snap = Math.max(0, (age - NET_WARN_TICKS) / SNAP_TICKS);
  const scale = 1 - snap * 0.8;
  const center = {
    x: points.reduce((sum, { x }) => sum + x, 0) / points.length,
    y: points.reduce((sum, { y }) => sum + y, 0) / points.length,
  };
  const strokeStyle = snap > 0 ? '#ffffff' : '#c9a6ff';
  ctx.globalAlpha = (snap > 0 ? 0.2 : (0.12 * age) / NET_WARN_TICKS) * (1 - snap);
  tracePolygon(ctx, points, scale, center);
  ctx.fillStyle = '#c9a6ff';
  ctx.fill();
  ctx.globalAlpha = (0.35 + 0.4 * Math.min(1, age / NET_WARN_TICKS)) * (1 - snap);
  ctx.strokeStyle = strokeStyle;
  for (const ringScale of [1, ...WEB_RINGS]) {
    tracePolygon(ctx, points, scale * ringScale, center);
    ctx.lineWidth = ringScale === 1 ? 3 : 1.2;
    ctx.stroke();
  }
  for (const { x, y } of points) {
    line(ctx, center.x, center.y, center.x + (x - center.x) * scale, center.y + (y - center.y) * scale, strokeStyle, 1.2);
  }
}

export const plugin = Object.freeze({
  roleKey: 'spider',
  palette: ROLE_PALETTE.spider,
  portrait: Object.freeze({ scale: 2.5, offsetX: 160, offsetY: 160 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([noise(2600, 1700, 0.04, 0.07), tone(330, 290, 0.05, 0.06, 'triangle')]),
    skills: Object.freeze({
      'spider_web:spin': Object.freeze([tone(1500, 2300, 0.13, 0.045), noise(5200, 6800, 0.1, 0.04)]),
      'spider_web:close': Object.freeze(chime([415, 494, 622], { step: 0.08, len: 0.14, vol: 0.09, type: 'triangle' })),
      'spider_web:snap': Object.freeze([noise(4500, 700, 0.14, 0.2), tone(620, 130, 0.2, 0.15, 'sawtooth')]),
      'skill_hit:spider_silk': Object.freeze([tone(720, 540, 0.08, 0.07, 'triangle')]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '蛛丝 ' + (t?.threads ?? 0) + ' 根' + (t?.nets > 0 ? ' · 收网' : '');
  },
  drawBody(ctx, frame) {
    const time = frame.time ?? 0;
    ctx.lineCap = 'round';
    for (const side of [1, -1]) {
      for (let i = 0; i < 4; i++) {
        const step = Math.sin(time * 9 + i * 1.7 + (side > 0 ? 0 : Math.PI)) * 3;
        const y = -17 + i * 11;
        const kneeY = y - 9 + i * 4 + step;
        line(ctx, side * 22, y, side * 36, kneeY, '#4d4360', 4.5);
        line(ctx, side * 36, kneeY, side * 44, y + 5 + i * 3, '#4d4360', 3);
      }
    }
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    for (const [x, y, r] of [[-7, -18, 4.5], [7, -18, 4.5], [-15, -14, 2.8], [15, -14, 2.8]]) circle(ctx, x, y, r, '#ff5d6c');
    for (const side of [1, -1]) line(ctx, side * 5, 19, side * 3, 26, '#f4efff', 3);
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball, snapshot }) {
    const { anchor = null, threads = [], nets = [] } = ball.roleState;
    ctx.save();
    if (anchor) {
      ctx.globalAlpha = 0.28;
      linePt(ctx, anchor, ball, SILK, 1.4);
    }
    for (const thread of threads) drawThread(ctx, thread);
    for (const net of nets) drawNet(ctx, net, snapshot.tick);
    ctx.restore();
  },
});

export default plugin;
