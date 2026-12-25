// 地形绘制（L1 地面层）：对局场地、地图缩略图与地图工坊共用。
import { TAU, circle, line, poly, ring } from './primitives.js';

const STONE = '#4b505e';
const STONE_LIGHT = '#6b7284';
const STONE_EDGE = '#cdd3e0';
const CHEVRON_GAP = 46;
export const PORTAL_COLOR = '#4be3c1';

/** 圆形区域内的小圆点分布（比例坐标），用来画气泡与裂纹，避免每帧随机闪烁。 */
const SPECKS = [[-0.45, -0.3, 0.09], [0.35, -0.45, 0.06], [0.1, 0.1, 0.11], [-0.25, 0.5, 0.07], [0.55, 0.3, 0.08]];

function drawPillar(ctx, { x, y, r }) {
  circle(ctx, x, y, r, STONE);
  circle(ctx, x - r * 0.12, y - r * 0.14, r * 0.68, STONE_LIGHT);
  ring(ctx, x, y, r, STONE_EDGE, 3);
}

function drawWall(ctx, { x, y, halfX, halfY, angle = 0 }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = STONE;
  ctx.fillRect(-halfX, -halfY, halfX * 2, halfY * 2);
  ctx.strokeStyle = STONE_EDGE;
  ctx.lineWidth = 3;
  ctx.strokeRect(-halfX, -halfY, halfX * 2, halfY * 2);
  ctx.restore();
}

function drawBumper(ctx, { x, y, r }, time) {
  circle(ctx, x, y, r, '#4a1230');
  ring(ctx, x, y, r - 3, '#ff4f9a', 5);
  circle(ctx, x, y, r * (0.42 + 0.05 * Math.sin(time * 5)), '#ffe14d');
}

function drawIce(ctx, { x, y, r }) {
  circle(ctx, x, y, r, 'rgba(110, 205, 255, 0.2)');
  ring(ctx, x, y, r, 'rgba(180, 236, 255, 0.55)', 2);
  for (const [sx, sy, size] of SPECKS) {
    line(ctx, x + sx * r, y + sy * r, x + (sx + size * 2) * r, y + (sy - size * 2) * r, 'rgba(225, 248, 255, 0.5)', 2);
  }
}

function drawSwamp(ctx, { x, y, r }, time) {
  circle(ctx, x, y, r, 'rgba(104, 128, 44, 0.42)');
  ring(ctx, x, y, r, 'rgba(158, 186, 82, 0.6)', 2);
  SPECKS.forEach(([sx, sy, size], i) => {
    const swell = 0.6 + 0.4 * Math.sin(time * 1.6 + i * 1.9);
    ring(ctx, x + sx * r, y + sy * r, size * r * swell, 'rgba(190, 214, 110, 0.55)', 2);
  });
}

function drawLava(ctx, { x, y, r }, time) {
  circle(ctx, x, y, r, 'rgba(214, 48, 12, 0.62)');
  circle(ctx, x, y, r * (0.66 + 0.04 * Math.sin(time * 2.4)), 'rgba(255, 122, 24, 0.6)');
  ring(ctx, x, y, r, '#ff8a3c', 3);
  SPECKS.forEach(([sx, sy, size], i) => {
    const swell = 0.55 + 0.45 * Math.sin(time * 2.2 + i * 2.3);
    circle(ctx, x + sx * r, y + sy * r, size * r * swell, '#ffd45c');
  });
}

function drawBelt(ctx, belt, time) {
  const { x, y, halfX, halfY, dirX, dirY } = belt;
  // 自制地图的 halfX 始终沿输送方向；自带地图的矩形不旋转，竖向输送时长边是 halfY。
  const upright = belt.angle === undefined && !dirX;
  const along = upright ? halfY : halfX;
  const across = upright ? halfX : halfY;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(dirY, dirX));
  ctx.beginPath();
  ctx.rect(-along, -across, along * 2, across * 2);
  ctx.fillStyle = 'rgba(120, 130, 150, 0.2)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(200, 210, 230, 0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.clip();
  const reach = across * 0.45;
  const shift = (time * 110) % CHEVRON_GAP;
  for (let at = -along - CHEVRON_GAP + shift; at < along + reach; at += CHEVRON_GAP) {
    poly(ctx, 'rgba(255, 219, 57, 0.4)',
      at, -reach, at + 9, -reach, at + 9 + reach, 0, at + 9, reach, at, reach, at + reach, 0);
  }
  ctx.restore();
}

function drawPortal(ctx, { x, y, r }, time) {
  circle(ctx, x, y, r, 'rgba(10, 46, 52, 0.85)');
  ring(ctx, x, y, r, PORTAL_COLOR, 4);
  ctx.lineCap = 'round';
  for (let arm = 0; arm < 3; arm++) {
    const angle = time * 2.2 + (arm * TAU) / 3;
    ctx.beginPath();
    ctx.arc(x, y, r * (0.36 + arm * 0.16), angle, angle + 2.2);
    ctx.strokeStyle = PORTAL_COLOR;
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

const PAINTERS = {
  pillar: drawPillar,
  wall: drawWall,
  bumper: drawBumper,
  ice: drawIce,
  swamp: drawSwamp,
  lava: drawLava,
  belt: drawBelt,
  portal: drawPortal,
};

export function drawTerrain(ctx, terrain, time = 0) {
  for (const item of terrain) PAINTERS[item.kind](ctx, item, time);
}

function traceOutline(ctx, outline) {
  ctx.beginPath();
  outline.forEach(({ x, y }, i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

/** 把后续绘制限制在非矩形场地以内；矩形场地由画布本身裁切。 */
export function clipToOutline(ctx, outline) {
  if (!outline.length) return;
  traceOutline(ctx, outline);
  ctx.clip();
}

/** 非矩形场地的边线；矩形场地的边线是画布的 CSS 边框。需先裁切，只露出内侧一半线宽。 */
export function drawOutline(ctx, outline, width = 6) {
  if (!outline.length) return;
  traceOutline(ctx, outline);
  ctx.lineJoin = 'miter';
  ctx.lineWidth = width * 2;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
}

/** 「随机」地图的缩略图：一颗骰子。 */
export function drawRandomMapSign(ctx, x, y, size) {
  ctx.fillStyle = '#ffdb39';
  ctx.fillRect(x - size, y - size, size * 2, size * 2);
  for (const [sx, sy] of [[-0.5, -0.5], [0.5, -0.5], [0, 0], [-0.5, 0.5], [0.5, 0.5]]) {
    ctx.beginPath();
    ctx.arc(x + sx * size, y + sy * size, size * 0.17, 0, TAU);
    ctx.fillStyle = '#101114';
    ctx.fill();
  }
}
