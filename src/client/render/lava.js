// 岩浆绘制：落点预警、岩浆滩、熔岩流与冷却后的岩壳在地面层，飞行中的熔岩弹在空中层。
import { TICK_HZ } from '../../config/constants.js';
import { circle, line, ring } from './primitives.js';

const BOMB_HOP = 90;
const FADE_TICKS = 90;
const CRUST = '#3d3532';
const CRUST_EDGE = '#8a7a72';

/** 岩壳裂纹（比例坐标），每多撞一次多露出一道。 */
const CRACKS = [[-0.7, -0.25, 0.1, 0.05, 0.35, -0.6], [-0.2, 0.75, 0.1, 0.05, 0.75, 0.3]];

function drawPatch(ctx, { x, y, r, halfX, halfY, angle = 0 }, scale, fill) {
  if (r) {
    circle(ctx, x, y, r * scale, fill);
    return;
  }
  const reach = Math.max(0, halfX - halfY);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineCap = 'round';
  line(ctx, -reach, 0, reach, 0, fill, halfY * scale * 2);
  ctx.restore();
}

/** 岩浆：越接近冷却越暗。 */
function drawMolten(ctx, record, tick, time) {
  const left = record.flowing ? FADE_TICKS : record.born + record.life - tick;
  ctx.save();
  ctx.globalAlpha = 0.45 + 0.45 * Math.min(1, Math.max(0, left / FADE_TICKS));
  drawPatch(ctx, record, 1, '#b5300d');
  drawPatch(ctx, record, 0.76 + 0.04 * Math.sin(time * 3 + record.x), '#ff7a1c');
  drawPatch(ctx, record, 0.4 + 0.06 * Math.sin(time * 4.3 + record.y), '#ffd45c');
  ctx.restore();
}

function drawCrust(ctx, record) {
  drawPatch(ctx, record, 1, CRUST_EDGE);
  drawPatch(ctx, record, 0.86, CRUST);
  const [spanX, spanY] = record.r ? [record.r, record.r] : [record.halfX, record.halfY];
  ctx.save();
  ctx.translate(record.x, record.y);
  ctx.rotate(record.angle ?? 0);
  ctx.strokeStyle = '#ff8a3c';
  ctx.lineWidth = 2.5;
  for (const [x1, y1, x2, y2, x3, y3] of CRACKS.slice(0, record.hits)) {
    ctx.beginPath();
    ctx.moveTo(x1 * spanX, y1 * spanY);
    ctx.lineTo(x2 * spanX, y2 * spanY);
    ctx.lineTo(x3 * spanX, y3 * spanY);
    ctx.stroke();
  }
  ctx.restore();
}

const progressOf = ({ born, life }, tick) => Math.min(1, (tick - born) / life);

function drawLanding(ctx, bomb, tick) {
  const progress = progressOf(bomb, tick);
  ctx.save();
  ctx.globalAlpha = 0.25 + 0.45 * progress;
  ring(ctx, bomb.x, bomb.y, bomb.r, '#ff8a3c', 2);
  circle(ctx, bomb.x, bomb.y, bomb.r * progress, 'rgba(255, 90, 30, 0.3)');
  ctx.restore();
}

export function drawLavaGround(ctx, lava, tick) {
  const time = tick / TICK_HZ;
  for (const record of lava) {
    if (record.kind === 'bomb') drawLanding(ctx, record, tick);
    else if (record.kind === 'crust') drawCrust(ctx, record);
    else drawMolten(ctx, record, tick, time);
  }
}

export function drawLavaBombs(ctx, lava, tick) {
  for (const bomb of lava) {
    if (bomb.kind !== 'bomb') continue;
    const progress = progressOf(bomb, tick);
    const x = bomb.fromX + (bomb.x - bomb.fromX) * progress;
    const y = bomb.fromY + (bomb.y - bomb.fromY) * progress - Math.sin(progress * Math.PI) * BOMB_HOP;
    const size = 5 + 11 * Math.sqrt(bomb.scale);
    circle(ctx, x, y, size, '#7a2411');
    circle(ctx, x, y, size * 0.7, '#ff7a1c');
    circle(ctx, x - size * 0.2, y - size * 0.2, size * 0.3, '#ffe08a');
  }
}
