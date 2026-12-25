// 火山与小火山的外观、音效和状态文案；小火山是同一套画法的缩小版。
import { TICK_HZ } from '../../config/constants.js';
import { chime, noise, tone } from '../audio/voices.js';
import { BOSS_PALETTE } from '../design/palette.js';
import { drawOrbHp } from '../render/orb-base.js';
import { TAU, circle, line, linePt } from '../render/primitives.js';

const RIDGES = 11;
const CRATER_RATIO = 0.5;
const STREAM_WARNING_TICKS = 84;
const STREAM_WARNING_LENGTH = 260;
const QUAKE_WARNING_TICKS = 108;
const QUAKE_FLASH_TICKS = 40;
const LINK_SEGMENTS = 12;
const VEIN = '#ff9a4d';

/** 山脚轮廓：半径按固定的起伏变化，每帧不抖动。 */
function drawSlope(ctx, radius, roughness, fill) {
  ctx.beginPath();
  for (let i = 0; i < RIDGES * 2; i++) {
    const angle = (i * TAU) / (RIDGES * 2);
    const r = radius * (1 - roughness * (0.5 + 0.5 * Math.sin(i * 2.4)));
    ctx[i ? 'lineTo' : 'moveTo'](Math.cos(angle) * r, Math.sin(angle) * r);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawVolcanoBody(ctx, frame) {
  const { ball, time = 0, sprites } = frame;
  const r = ball.radius;
  const isAwake = Boolean(ball.telemetry?.awake);
  const pulse = 0.5 + 0.5 * Math.sin(time * (isAwake ? 6 : 2.4));
  sprites?.drawGlow?.(ctx, 0, 0, r * 1.5, isAwake ? '#ff3d1f' : '#ff7a2e', 0.55 + 0.3 * pulse);
  circle(ctx, 0, 0, r, '#2a1a18');
  drawSlope(ctx, r, 0.12, '#4a2f29');
  drawSlope(ctx, r * 0.8, 0.14, '#5f3d33');
  ctx.save();
  ctx.lineCap = 'round';
  ctx.globalAlpha = isAwake ? 0.75 + 0.25 * pulse : 0.55;
  for (let i = 0; i < 6; i++) {
    const angle = (i * TAU) / 6 + 0.3;
    const bend = angle + (i % 2 ? 0.22 : -0.22);
    const [inner, middle, outer] = [CRATER_RATIO, 0.7, isAwake ? 0.98 : 0.86].map((k) => k * r);
    line(ctx, Math.cos(angle) * inner, Math.sin(angle) * inner, Math.cos(bend) * middle, Math.sin(bend) * middle, VEIN, r * 0.08);
    line(ctx, Math.cos(bend) * middle, Math.sin(bend) * middle, Math.cos(angle) * outer, Math.sin(angle) * outer, VEIN, r * 0.05);
  }
  ctx.restore();
  drawSlope(ctx, r * (CRATER_RATIO + 0.1), 0.12, '#2a1a18');
  circle(ctx, 0, 0, r * CRATER_RATIO, '#c93a10');
  circle(ctx, 0, 0, r * (CRATER_RATIO - 0.1 + 0.04 * pulse), '#ff7a1c');
  for (let i = 0; i < 4; i++) {
    const angle = i * 2.1 + time * 0.5;
    const swell = 0.5 + 0.5 * Math.sin(time * 3 + i * 1.7);
    circle(ctx, Math.cos(angle) * r * 0.32, Math.sin(angle) * r * 0.32, r * 0.07 * swell, '#ffd45c');
  }
  if (!frame.isPortrait) drawOrbHp(ctx, frame);
}

/** 熔岩流出发前，沿喷发方向亮起一段逐渐变长的裂缝。 */
function drawStreamWarning(ctx, ball) {
  const { streamAngle, streamIn } = ball.roleState;
  if (streamAngle == null) return;
  const progress = 1 - streamIn / STREAM_WARNING_TICKS;
  const reach = ball.radius + STREAM_WARNING_LENGTH * progress * (ball.radius / 66);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.25 + 0.5 * progress;
  line(ctx, ball.x, ball.y, ball.x + Math.cos(streamAngle) * reach, ball.y + Math.sin(streamAngle) * reach, '#ff5a1f', 6);
  ctx.restore();
}

/** 地脉：预警时由暗变亮，地震瞬间整条炸开。 */
function drawLeyLine(ctx, from, to, { quakeIn, quakedAt }, tick) {
  const charge = 1 - quakeIn / QUAKE_WARNING_TICKS;
  const flash = quakedAt == null ? 0 : 1 - (tick - quakedAt) / QUAKE_FLASH_TICKS;
  if (charge <= 0 && flash <= 0) return;
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const length = Math.hypot(dx, dy) || 1;
  const sway = flash > 0 ? 16 * flash : 3 + 5 * charge;
  const points = Array.from({ length: LINK_SEGMENTS + 1 }, (_, i) => {
    const along = i / LINK_SEGMENTS;
    const offset = i % LINK_SEGMENTS ? sway * Math.sin(i * 2.9 + tick * 0.4) : 0;
    return { x: from.x + dx * along - (dy / length) * offset, y: from.y + dy * along + (dx / length) * offset };
  });
  ctx.save();
  ctx.lineCap = 'round';
  ctx.globalAlpha = flash > 0 ? 0.35 * flash : 0.16 * charge;
  linePt(ctx, from, to, '#ff7a2e', 80);
  ctx.globalAlpha = flash > 0 ? flash : 0.3 + 0.6 * charge;
  for (let i = 1; i < points.length; i++) linePt(ctx, points[i - 1], points[i], flash > 0 ? '#fff0c2' : VEIN, flash > 0 ? 7 : 4);
  ctx.restore();
}

function drawUnderlay(ctx, { ball, snapshot }) {
  drawStreamWarning(ctx, ball);
  if (!ball.telemetry?.awake) return;
  for (const crater of snapshot.balls) {
    if (crater.alive && crater.roleKey === 'crater') drawLeyLine(ctx, ball, crater, ball.roleState, snapshot.tick);
  }
}

const seconds = (ticks = 0) => `${Math.ceil(ticks / TICK_HZ)} 秒`;

const SKILL_SOUNDS = Object.freeze({
  'volcano_erupt:erupt': Object.freeze([noise(900, 90, 0.4, 0.26), tone(120, 38, 0.45, 0.24, 'triangle')]),
  'volcano_erupt:splash': Object.freeze([noise(1500, 220, 0.2, 0.09), tone(150, 60, 0.16, 0.07, 'triangle')]),
  'volcano_erupt:stream': Object.freeze([noise(260, 1400, 0.4, 0.24), noise(700, 120, 0.4, 0.2, 0.3), tone(70, 46, 0.7, 0.2, 'sawtooth')]),
  'volcano_erupt:crack': Object.freeze([noise(2400, 600, 0.07, 0.12), tone(210, 130, 0.07, 0.08, 'triangle')]),
  'volcano_erupt:crumble': Object.freeze([noise(2600, 260, 0.24, 0.16), tone(170, 60, 0.2, 0.1, 'triangle')]),
  'volcano_erupt:awaken': Object.freeze([
    tone(58, 34, 0.75, 0.3, 'sawtooth'), noise(300, 1800, 0.4, 0.26), ...chime([147, 139, 110], { step: 0.2, len: 0.35, vol: 0.13, type: 'sawtooth' }),
  ]),
  'volcano_erupt:rise': Object.freeze([tone(60, 190, 0.4, 0.14, 'triangle'), noise(240, 900, 0.35, 0.14)]),
  'volcano_erupt:link': Object.freeze([tone(82, 330, 0.75, 0.12, 'sawtooth'), tone(123, 494, 0.75, 0.07)]),
  'volcano_erupt:quake': Object.freeze([tone(72, 31, 0.6, 0.32, 'triangle'), noise(1200, 70, 0.4, 0.32), noise(500, 60, 0.4, 0.2, 0.18)]),
});

function createVolcanoVisual(roleKey, portraitScale, formatTelemetry) {
  return Object.freeze({
    roleKey,
    palette: BOSS_PALETTE[roleKey],
    portrait: Object.freeze({ scale: portraitScale, offsetX: 160, offsetY: 160 }),
    needsTargetAngle: false,
    audioProfile: Object.freeze({ bounce: Object.freeze([]), skills: SKILL_SOUNDS }),
    formatDemoBadge: () => '技能演示',
    formatTelemetry,
    drawBody: drawVolcanoBody,
    drawUnderlay,
  });
}

export const BOSS_VISUAL_PLUGINS = Object.freeze([
  createVolcanoVisual('volcano', 2, ({ awake, streamTicksRemaining, quakeTicksRemaining }) => (
    `熔岩流 ${seconds(streamTicksRemaining)}${awake ? ` · 第二阶段 · 地脉 ${seconds(quakeTicksRemaining)}` : ''}`
  )),
  createVolcanoVisual('crater', 3.2, ({ castTicksRemaining }) => `喷发 ${seconds(castTicksRemaining)}`),
]);
