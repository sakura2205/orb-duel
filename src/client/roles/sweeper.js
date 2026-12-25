import { chime, noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, line, poly, label } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const CLOSED = 0;
const EXPLODED = 2;
const DEAL_TICKS = 36;
const FADE_TICKS = 120;
const BOARD_ALPHA = 0.38;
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

export const plugin = Object.freeze({
  roleKey: 'sweeper',
  palette: ROLE_PALETTE.sweeper,
  portrait: Object.freeze({ scale: 2.6, offsetX: 156, offsetY: 174 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(520, 390, 0.08, 0.07, 'triangle')]),
    skills: Object.freeze({
      'sweeper_mine:deal': Object.freeze([
        ...chime([440, 660, 550, 880], { step: 0.04, len: 0.05, vol: 0.035, type: 'square' }),
      ]),
      'sweeper_mine:mine': Object.freeze([noise(1700, 120, 0.3, 0.2), tone(150, 45, 0.28, 0.17, 'triangle')]),
    }),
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
    // 雷区只留淡淡的暗记，不遮挡地形：未翻开的格子一个小点，数字与弹坑半透明。
    const visible = Math.max(0, Math.min(
      1,
      (snapshot.tick - board.born) / DEAL_TICKS,
      (board.endTick - snapshot.tick) / FADE_TICKS,
    ));
    ctx.save();
    ctx.globalAlpha = visible * BOARD_ALPHA;
    cells.forEach((cell, index) => {
      const x = ((index % cols) + 0.5) * cellW;
      const y = (Math.floor(index / cols) + 0.5) * cellH;
      if (cell === CLOSED) {
        circle(ctx, x, y, 2, '#dbe7f2');
      } else if (cell === EXPLODED) {
        drawMine(ctx, x, y, size * 0.14, '#ff8a6b');
      } else if (numbers[index] > 0) {
        label(ctx, numbers[index], x, y, NUMBER_INKS[numbers[index]], Math.round(size * 0.32));
      }
    });
    // 殉爆引线：即将连锁的地雷闪烁示警，保持醒目。
    ctx.globalAlpha = visible;
    for (const fuse of board.fuses) {
      const x = ((fuse.index % cols) + 0.5) * cellW;
      const y = (Math.floor(fuse.index / cols) + 0.5) * cellH;
      drawMine(ctx, x, y, size * 0.22, snapshot.tick % 8 < 4 ? '#ffffff' : '#ff4757');
    }
    ctx.restore();
  },
});

export default plugin;
