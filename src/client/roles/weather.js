import { chime, noise, tone } from '../audio/voices.js';
import { TICK_HZ } from '../../config/constants.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, line, poly, ring, TAU } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const NAMES = Object.freeze({
  calm: '晴', rain: '暴雨', gale: '大风', storm: '雷雨', rainbow: '彩虹', tailwind: '顺风',
});
const RAINBOW = Object.freeze(['#ff6b6b', '#ffb347', '#ffe66d', '#5be49b', '#5ab8ff', '#b088ff']);
const WARN_TICKS = 54;
const FLASH_TICKS = 18;
const DROP_LOOK = Object.freeze({
  bolt: Object.freeze({ radius: 52, color: '#ffe66d' }),
  hail: Object.freeze({ radius: 24, color: '#bfe6ff' }),
});
const RAIN_LINES = 46;
const WIND_LINES = 16;

/** 把递增的数折回 [0, size)，让雨丝和风线循环穿过全场。 */
const wrap = (value, size) => ((value % size) + size) % size;

function drawRain(ctx, { width, height }, time) {
  ctx.globalAlpha = 0.16;
  for (let i = 0; i < RAIN_LINES; i++) {
    const y = wrap(i * 83 + time * (620 + (i % 5) * 40), height + 40) - 20;
    const x = wrap(i * 137 - y * 0.2, width);
    line(ctx, x, y, x - 4, y + 20, '#9fd0ff', 1.6);
  }
}

/** 顺着风向滑过的长线，看得出风往哪边吹。 */
function drawWind(ctx, { width, height }, wind, time, color) {
  const span = Math.hypot(width, height);
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate(wind);
  ctx.globalAlpha = 0.14;
  for (let i = 0; i < WIND_LINES; i++) {
    const x = wrap(i * 211 + time * (420 + (i % 4) * 60), span) - span / 2;
    const y = ((i + 0.5) / WIND_LINES - 0.5) * span;
    line(ctx, x, y, x + 60 + (i % 3) * 24, y, color, 2);
  }
  ctx.restore();
}

function drawRainbow(ctx, { width, height }) {
  ctx.globalAlpha = 0.1;
  RAINBOW.forEach((color, i) => {
    ctx.beginPath();
    ctx.arc(width / 2, height * 1.02, Math.min(width / 2, height) * 0.9 - i * 11, Math.PI, TAU);
    ctx.lineWidth = 11;
    ctx.strokeStyle = color;
    ctx.stroke();
  });
}

/** 落点预警：外圈固定，内圈越收越紧，合上时落下。 */
function drawWarning(ctx, drop, tick) {
  const { radius, color } = DROP_LOOK[drop.kind];
  const left = Math.max(0, 1 - (tick - drop.born) / WARN_TICKS);
  ctx.globalAlpha = 0.5;
  ring(ctx, drop.x, drop.y, radius, color, 1.5);
  ctx.globalAlpha = 0.35;
  ring(ctx, drop.x, drop.y, radius * left, color, 2);
}

function drawBolt(ctx, { x, y, born }, tick) {
  ctx.globalAlpha = 1 - (tick - born) / FLASH_TICKS;
  poly(ctx, '#ffe66d', x + 10, y - 130, x - 16, y - 58, x, y - 62, x - 10, y, x + 20, y - 78, x + 4, y - 74, x + 24, y - 130);
  ring(ctx, x, y, DROP_LOOK.bolt.radius, '#fff6c2', 4);
}

function drawLeaf(ctx, { x, y, vx, vy, lifeTicks }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(vy, vx) + Math.sin(lifeTicks * 0.12) * 0.9);
  poly(ctx, '#e39a3b', -11, 0, 0, -6, 12, 0, 0, 6);
  line(ctx, -14, 0, 9, 0, '#9c5f1c', 1.5);
  ctx.restore();
}

/** 头顶的小云，云下挂着当前天气的记号。 */
function drawCloud(ctx, weather, time) {
  const bob = Math.sin(time * 2.4) * 1.5;
  ctx.save();
  ctx.translate(0, -38 + bob);
  if (weather === 'rainbow') {
    RAINBOW.slice(0, 4).forEach((color, i) => {
      ctx.beginPath();
      ctx.arc(0, 2, 26 - i * 3, Math.PI, TAU);
      ctx.lineWidth = 3;
      ctx.strokeStyle = color;
      ctx.stroke();
    });
  } else if (weather === 'calm' || weather === 'tailwind') {
    circle(ctx, 13, -10, 10, '#ffd84d');
  }
  const cloud = weather === 'storm' || weather === 'rain' ? '#a9b6cf' : '#f3f6ff';
  for (const [x, y, r] of [[-14, 0, 9], [0, -6, 12], [14, 0, 9], [0, 2, 10]]) circle(ctx, x, y, r, cloud);
  if (weather === 'rain') for (const x of [-11, 0, 11]) line(ctx, x, 11, x - 3, 18, '#58b4ff', 2.5);
  if (weather === 'storm') poly(ctx, '#ffe033', 3, 6, -6, 17, 0, 17, -3, 26, 8, 14, 2, 14, 7, 6);
  if (weather === 'gale' || weather === 'tailwind') for (const y of [-3, 3]) line(ctx, -32 + y, y, -22 + y, y, '#c9f4ff', 2.5);
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'weather',
  palette: ROLE_PALETTE.weather,
  portrait: Object.freeze({ scale: 2.4, offsetX: 160, offsetY: 176 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(720, 560, 0.1, 0.06), noise(1800, 2600, 0.08, 0.04)]),
    skills: Object.freeze({
      'weather_shift:rain': Object.freeze([noise(3800, 2600, 0.4, 0.1), noise(2600, 3400, 0.38, 0.07, 0.25)]),
      'weather_shift:gale': Object.freeze([noise(350, 1400, 0.4, 0.15), noise(1400, 400, 0.4, 0.12, 0.3)]),
      'weather_shift:storm': Object.freeze([noise(260, 90, 0.4, 0.22), tone(75, 42, 0.6, 0.18)]),
      'weather_shift:rainbow': Object.freeze([
        ...chime([523, 587, 659, 784, 880, 1046], { step: 0.055, len: 0.2, vol: 0.055 }),
      ]),
      'weather_shift:tailwind': Object.freeze([noise(600, 3000, 0.28, 0.12), tone(440, 880, 0.24, 0.07)]),
      'weather_shift:bolt': Object.freeze([noise(5000, 500, 0.12, 0.09), tone(210, 70, 0.14, 0.07, 'sawtooth')]),
      'skill_hit:weather_hail': Object.freeze([tone(1900, 1500, 0.05, 0.07, 'triangle')]),
      'skill_hit:weather_leaf': Object.freeze([noise(1700, 800, 0.08, 0.1)]),
      'skill_hit:weather_ram': Object.freeze([noise(900, 260, 0.12, 0.16), tone(260, 120, 0.12, 0.1, 'triangle')]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return (NAMES[t?.weather] ?? NAMES.calm) + ' ' + (t?.level ?? 0) + ' 级 · 变天 '
      + Math.ceil((t?.castTicksRemaining ?? 0) / TICK_HZ) + ' 秒';
  },
  drawBody(ctx, frame) {
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    drawCloud(ctx, frame.ball.roleState?.weather ?? 'calm', frame.time ?? 0);
    drawOrbHp(ctx, frame);
  },
  /** 全场效果只铺淡淡一层，地形和小球都要看得清。 */
  drawUnderlay(ctx, { ball, snapshot, time = 0 }) {
    const { weather, wind = 0, drops = [] } = ball.roleState;
    ctx.save();
    ctx.lineCap = 'round';
    if (weather === 'rain' || weather === 'storm') drawRain(ctx, snapshot, time);
    else if (weather === 'gale') drawWind(ctx, snapshot, wind, time, '#d6f3ff');
    else if (weather === 'rainbow') drawRainbow(ctx, snapshot);
    else if (weather === 'tailwind') drawWind(ctx, snapshot, wind, time, ROLE_PALETTE.weather.accent);
    for (const drop of drops) drawWarning(ctx, drop, snapshot.tick);
    ctx.restore();
  },
  drawEntity(ctx, { ball, snapshot }) {
    const { drops = [], leaves = [], flash = null } = ball.roleState;
    ctx.save();
    for (const leaf of leaves) drawLeaf(ctx, leaf);
    for (const drop of drops) {
      if (drop.kind !== 'hail') continue;
      const left = Math.max(0, 1 - (snapshot.tick - drop.born) / WARN_TICKS);
      circle(ctx, drop.x + left * 24, drop.y - left * 200, 7, '#e6f6ff');
    }
    if (flash && snapshot.tick - flash.born < FLASH_TICKS) drawBolt(ctx, flash, snapshot.tick);
    ctx.restore();
  },
});

export default plugin;
