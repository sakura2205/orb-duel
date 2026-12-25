import { chime, noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const CELL = 40;
const WARN_TICKS = 48;
const CRUMBLE_TICKS = 36;
/** 与引擎 TETRO_SHAPES 顺序一致：I O T S Z J L。 */
const COLORS = Object.freeze(['#19d3f3', '#ffd92e', '#b45cff', '#3ddc64', '#ff4757', '#3f7bff', '#ff9a2e']);
const BADGE_CELLS = Object.freeze([[-1, 0], [0, 0], [1, 0], [0, -1]]);

/** 一格立体方块：亮顶边、暗底边、内芯高光。 */
function drawCell(ctx, x, y, size, color) {
  const bevel = size * 0.14;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = '#ffffff80';
  ctx.fillRect(x, y, size, bevel);
  ctx.fillRect(x, y, bevel, size);
  ctx.fillStyle = '#00000059';
  ctx.fillRect(x, y + size - bevel, size, bevel);
  ctx.fillRect(x + size - bevel, y, bevel, size);
  ctx.fillStyle = '#ffffff2e';
  ctx.fillRect(x + size * 0.3, y + size * 0.3, size * 0.4, size * 0.4);
}

export const plugin = Object.freeze({
  roleKey: 'tetro',
  palette: ROLE_PALETTE.tetro,
  portrait: Object.freeze({ scale: 2.6, offsetX: 160, offsetY: 170 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(330, 495, 0.08, 0.05, 'square')]),
    skills: Object.freeze({
      'tetro_drop:drop': Object.freeze([
        ...chime([392, 494, 587], { step: 0.05, len: 0.07, vol: 0.045, type: 'square' }),
      ]),
      'tetro_drop:land': Object.freeze([tone(165, 98, 0.09, 0.07, 'square'), noise(600, 200, 0.07, 0.07)]),
      'skill_hit:tetro_block': Object.freeze([tone(262, 131, 0.1, 0.07, 'square')]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    const pieces = t?.pieces ?? 0;
    return pieces > 0
      ? '落块 ×' + pieces
      : '方块 ' + Math.ceil((t?.castTicksRemaining ?? 0) / 120) + ' 秒';
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    // 四块不同颜色的小方块按 90° 顿挫旋转，头顶一枚 T 形徽记。
    const step = Math.floor(t * 1.4);
    const ease = Math.min(1, (t * 1.4 - step) * 3);
    ctx.save();
    ctx.rotate((step + ease) * (Math.PI / 2));
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      drawCell(ctx, 29, -5, 10, COLORS[(i * 2 + 1) % COLORS.length]);
    }
    ctx.restore();
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    for (const [col, row] of BADGE_CELLS) drawCell(ctx, col * 9 - 4.5, row * 9 - 32, 9, COLORS[2]);
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball, snapshot }) {
    // 落点预警：整列淡色光柱，越接近下落越亮。
    ctx.save();
    for (const piece of ball.roleState.pieces ?? []) {
      const wait = piece.fallAt - snapshot.tick;
      if (wait > WARN_TICKS) continue;
      const cols = Math.max(...piece.cells.map(([col]) => col)) + 1;
      ctx.globalAlpha = wait > 0 ? 0.16 * (1 - wait / WARN_TICKS) : 0.1;
      ctx.fillStyle = COLORS[piece.shape];
      ctx.fillRect(piece.x, 0, cols * CELL, snapshot.height);
    }
    ctx.restore();
  },
  drawEntity(ctx, { ball, snapshot }) {
    const rs = ball.roleState;
    for (const piece of rs.pieces ?? []) {
      if (piece.fallAt > snapshot.tick) continue;
      for (const [col, row] of piece.cells) {
        drawCell(ctx, piece.x + col * CELL, piece.y + row * CELL, CELL, COLORS[piece.shape]);
      }
    }
    // 触底消失：每格收缩成亮点并向上散开。
    ctx.save();
    for (const crumble of rs.crumbles ?? []) {
      const p = Math.min(1, (snapshot.tick - crumble.tick) / CRUMBLE_TICKS);
      ctx.globalAlpha = 1 - p;
      const size = CELL * (1 - p * 0.75);
      for (const [col, row] of crumble.cells) {
        const x = crumble.x + (col + 0.5) * CELL + (col - 1) * 14 * p;
        const y = crumble.y + (row + 0.5) * CELL - 26 * p * (1 - p);
        drawCell(ctx, x - size / 2, y - size / 2, size, p < 0.18 ? '#ffffff' : COLORS[crumble.shape]);
      }
    }
    ctx.restore();
  },
});

export default plugin;
