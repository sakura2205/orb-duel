import { ROLE_PALETTE } from '../design/palette.js';
import { circle, line, poly, label } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const CLOSED = 0;
const EXPLODED = 2;
const DEAL_TICKS = 36;
const FADE_TICKS = 120;
/** 经典扫雷数字配色，按黑底提亮。 */
const NUMBER_INKS = Object.freeze(['', '#6f9dff', '#5fd36b', '#ff6b6b', '#b48cff', '#ffb05c', '#4fd6d6', '#ffffff', '#c0c4cc']);

function drawMine(ctx, x, y, r, color = '#15171c') {
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 4;
    const dx = Math.cos(a) * r * 1.45;
    const dy = Math.sin(a) * r * 1.45;
    line(ctx, x - dx, y - dy, x + dx, y + dy, color, r * 0.32);
  }
  circle(ctx, x, y, r, color);
  circle(ctx, x - r * 0.32, y - r * 0.32, r * 0.26, '#ffffffd0');
}

function drawClosedCell(ctx, x, y, w, h) {
  ctx.fillStyle = '#8fa3b52b';
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  ctx.fillStyle = '#dbe7f24d';
  ctx.fillRect(x + 2, y + 2, w - 4, 3);
  ctx.fillRect(x + 2, y + 2, 3, h - 4);
  ctx.fillStyle = '#0000008c';
  ctx.fillRect(x + 2, y + h - 5, w - 4, 3);
  ctx.fillRect(x + w - 5, y + 2, 3, h - 4);
}

export const plugin = Object.freeze({
  roleKey: 'sweeper',
  palette: ROLE_PALETTE.sweeper,
  portrait: Object.freeze({ scale: 2.6, offsetX: 156, offsetY: 174 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([Object.freeze({ from: 520, to: 390, len: 0.08, vol: 0.07, type: 'triangle' })]),
    cast: Object.freeze({ baseHz: 220, mult: 0.6, waveform: 'square' }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    if ((t?.boardTicks ?? 0) > 0) {
      return '余雷 ' + (t.minesLeft ?? 0) + ' · ' + Math.ceil(t.boardTicks / 120) + ' 秒';
    }
    return '布雷 ' + Math.ceil((t?.castTicksRemaining ?? 0) / 120) + ' 秒';
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    const wave = Math.sin(t * 6) * 2;
    // 头顶小红旗，球侧两枚地雷。
    line(ctx, 0, -26, 0, -50, '#e9eef5', 3);
    poly(ctx, '#ff4757', 1, -50, 19, -44 + wave, 1, -37);
    poly(ctx, '#ff8a94', 1, -50, 12, -47 + wave * 0.6, 1, -44);
    for (const side of [-1, 1]) drawMine(ctx, side * 32, 9, 6, '#5d6b7a');
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball, snapshot }) {
    const { board } = ball.roleState;
    if (!board) return;
    const { cols, cellW, cellH, cells, numbers } = board;
    const size = Math.min(cellW, cellH);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(
      1,
      (snapshot.tick - board.born) / DEAL_TICKS,
      (board.endTick - snapshot.tick) / FADE_TICKS,
    ));
    cells.forEach((cell, index) => {
      const x = (index % cols) * cellW;
      const y = Math.floor(index / cols) * cellH;
      if (cell === CLOSED) {
        drawClosedCell(ctx, x, y, cellW, cellH);
      } else if (cell === EXPLODED) {
        ctx.fillStyle = '#ff475755';
        ctx.fillRect(x + 1, y + 1, cellW - 2, cellH - 2);
        drawMine(ctx, x + cellW / 2, y + cellH / 2, size * 0.2, '#ff8a6b');
      } else if (numbers[index] > 0) {
        label(ctx, numbers[index], x + cellW / 2, y + cellH / 2, NUMBER_INKS[numbers[index]], Math.round(size * 0.46));
      }
    });
    // 殉爆引线：即将连锁的地雷闪烁示警。
    for (const fuse of board.fuses) {
      const x = ((fuse.index % cols) + 0.5) * cellW;
      const y = (Math.floor(fuse.index / cols) + 0.5) * cellH;
      drawMine(ctx, x, y, size * 0.22, snapshot.tick % 8 < 4 ? '#ffffff' : '#ff4757');
    }
    ctx.restore();
  },
});

export default plugin;
