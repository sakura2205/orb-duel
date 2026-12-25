import { BALL_RADIUS, BASE_SPEED, DT } from '../../config/constants.js';
import { enemiesOf } from '../rules/targeting.js';

const PERIOD = 360;
const CELL = 40;
const WARN_TICKS = 48;          // 0.4s 落点预警
const STAGGER_TICKS = 36;       // 同一轮方块依次落下的间隔
const MIN_PIECES = 2;
const EXTRA_PIECES = 3;         // 每轮 2～4 块
const FALL_SPEED = 460;
const PIECE_DAMAGE = 10;
const CRUMBLE_TICKS = 36;       // 落地碎裂的表现时长

/** 七种方块，每格为 [列, 行]。 */
export const TETRO_SHAPES = Object.freeze([
  [[0, 0], [1, 0], [2, 0], [3, 0]],
  [[0, 0], [1, 0], [0, 1], [1, 1]],
  [[0, 0], [1, 0], [2, 0], [1, 1]],
  [[1, 0], [2, 0], [0, 1], [1, 1]],
  [[0, 0], [1, 0], [1, 1], [2, 1]],
  [[0, 0], [0, 1], [1, 1], [2, 1]],
  [[2, 0], [0, 1], [1, 1], [2, 1]],
]);

function signal(ctx, ball, action, at) {
  ctx.emit('tetro_drop', { ballId: ball.id, action, x: at.x, y: at.y });
}

/** 顺时针旋转 90°，并把左上角对齐回 (0, 0)。 */
export function rotateCells(cells) {
  const rows = Math.max(...cells.map(([, row]) => row));
  return cells.map(([col, row]) => [rows - row, col]);
}

function span(cells, axis) {
  return (Math.max(...cells.map((cell) => cell[axis])) + 1) * CELL;
}

/** 方块左边缘对齐网格列，并保证整块留在场内。 */
function snapColumn(x, cells, width) {
  const lastColumn = Math.max(0, Math.floor((width - span(cells, 0)) / CELL));
  return Math.min(lastColumn, Math.max(0, Math.round(x / CELL))) * CELL;
}

function createPiece(ctx, delay) {
  const { state, tick } = ctx;
  const shape = ctx.randomInt(TETRO_SHAPES.length);
  let cells = TETRO_SHAPES[shape];
  for (let turns = ctx.randomInt(4); turns > 0; turns--) cells = rotateCells(cells);
  return {
    shape,
    cells: cells.map((cell) => [...cell]),
    x: snapColumn(ctx.rng.next() * state.width, cells, state.width),
    y: -span(cells, 1),
    fallAt: tick + WARN_TICKS + delay,
    turnY: state.height * (0.15 + ctx.rng.next() * 0.6),
    hitIds: [],
  };
}

function touches(piece, target) {
  return piece.cells.some(([col, row]) => {
    const left = piece.x + col * CELL;
    const top = piece.y + row * CELL;
    const dx = target.x - Math.max(left, Math.min(left + CELL, target.x));
    const dy = target.y - Math.max(top, Math.min(top + CELL, target.y));
    return Math.hypot(dx, dy) <= BALL_RADIUS;
  });
}

function centerOf(piece) {
  return { x: piece.x + span(piece.cells, 0) / 2, y: piece.y + span(piece.cells, 1) / 2 };
}

export const tetroPlugin = {
  roleKey: 'tetro',
  tickOrder: 59,
  initRoleState: () => ({ age: 240, pieces: [], crumbles: [] }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;
    const enemies = enemiesOf(ball, state);
    rs.crumbles = rs.crumbles.filter((entry) => tick - entry.tick < CRUMBLE_TICKS);

    if (ctx.ready(ball, PERIOD) && enemies.length) {
      const count = MIN_PIECES + ctx.randomInt(EXTRA_PIECES);
      for (let i = 0; i < count; i++) rs.pieces.push(createPiece(ctx, i * STAGGER_TICKS));
      ctx.cast(ball);
      signal(ctx, ball, 'drop', ball);
    }

    const falling = [];
    for (const piece of rs.pieces) {
      if (tick < piece.fallAt) {
        falling.push(piece);
        continue;
      }
      piece.y += FALL_SPEED * DT;
      // 半空随机高度翻转一次，落点宽度随之改变。
      if (piece.turnY != null && piece.y >= piece.turnY) {
        piece.cells = rotateCells(piece.cells);
        piece.x = snapColumn(piece.x, piece.cells, state.width);
        piece.turnY = null;
      }
      for (const enemy of enemies) {
        if (!enemy.alive || enemy.phaseUntil > tick || piece.hitIds.includes(enemy.id)) continue;
        if (!touches(piece, enemy)) continue;
        piece.hitIds.push(enemy.id);
        enemy.vy = Math.max(Math.abs(enemy.vy), BASE_SPEED * 0.6);
        ctx.hit(ball, enemy, PIECE_DAMAGE, { kind: 'tetro_block', reportHit: true });
        if (!ball.alive) return;
      }
      // 触底直接消失，不留下任何障碍。
      if (piece.y + span(piece.cells, 1) >= state.height) {
        rs.crumbles.push({ shape: piece.shape, cells: piece.cells, x: piece.x, y: piece.y, tick });
        signal(ctx, ball, 'land', centerOf(piece));
      } else {
        falling.push(piece);
      }
    }
    rs.pieces = falling;
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.pieces = [];
    ball.roleState.crumbles = [];
  },
  getTelemetry(ball) {
    const rs = ball.roleState;
    return {
      kind: 'tetro',
      pieces: rs.pieces.length,
      castTicksRemaining: Math.max(0, PERIOD - rs.age),
    };
  },
};
