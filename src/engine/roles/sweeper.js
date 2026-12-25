import { BALL_RADIUS } from '../../config/constants.js';
import { isInside } from '../rules/arena.js';
import { dist, isAlive } from '../rules/targeting.js';

const PERIOD = 360;             // 两局之间的洗牌时间
const BOARD_TICKS = 1080;       // 每局雷区最多 9 秒
const CELL_TARGET = 52;
const MINE_DENSITY = 0.07;
const BLAST_RADIUS = 52;
const MINE_DAMAGE = 8;
const SELF_DAMAGE = 1;
const CHAIN_CHANCE = 0.5;       // 相邻地雷被殉爆的概率
const CHAIN_TICKS = 18;

const CLOSED = 0;
const OPENED = 1;
const EXPLODED = 2;
const MINE = -1;

function signal(ctx, ball, action, at) {
  ctx.emit('sweeper_mine', { ballId: ball.id, action, x: at.x, y: at.y });
}

function neighbors(board, index) {
  const col = index % board.cols;
  const row = Math.floor(index / board.cols);
  const result = [];
  for (let r = Math.max(0, row - 1); r <= Math.min(board.rows - 1, row + 1); r++) {
    for (let c = Math.max(0, col - 1); c <= Math.min(board.cols - 1, col + 1); c++) {
      if (c !== col || r !== row) result.push(r * board.cols + c);
    }
  }
  return result;
}

function cellAt(board, at) {
  const col = Math.min(board.cols - 1, Math.max(0, Math.floor(at.x / board.cellW)));
  const row = Math.min(board.rows - 1, Math.max(0, Math.floor(at.y / board.cellH)));
  return row * board.cols + col;
}

function cellCenter(board, index) {
  return {
    x: ((index % board.cols) + 0.5) * board.cellW,
    y: (Math.floor(index / board.cols) + 0.5) * board.cellH,
  };
}

/** 铺一局新雷区：每颗存活球脚下及周围一圈必定无雷，其余格子随机埋雷。 */
export function dealBoard(ctx) {
  const { state, tick } = ctx;
  const cols = Math.round(state.width / CELL_TARGET);
  const rows = Math.round(state.height / CELL_TARGET);
  const board = {
    cols,
    rows,
    cellW: state.width / cols,
    cellH: state.height / rows,
    numbers: new Array(cols * rows).fill(0),
    cells: new Array(cols * rows).fill(OPENED),
    fuses: [],
    minesLeft: 0,
    born: tick,
    endTick: tick + BOARD_TICKS,
  };
  const safe = new Set();
  for (const ball of state.balls.filter(isAlive)) {
    const index = cellAt(board, ball);
    for (const near of [index, ...neighbors(board, index)]) safe.add(near);
  }
  // 格心落在场外的格子不埋雷，直接算翻开。
  const field = board.numbers.map((_, index) => index).filter((index) => {
    const center = cellCenter(board, index);
    return isInside(state.edges, center.x, center.y);
  });
  for (const index of field) board.cells[index] = CLOSED;
  const candidates = field.filter((index) => !safe.has(index));
  const mineCount = Math.min(candidates.length, Math.round(field.length * MINE_DENSITY));
  for (; board.minesLeft < mineCount; board.minesLeft++) {
    const [index] = candidates.splice(ctx.randomInt(candidates.length), 1);
    board.numbers[index] = MINE;
  }
  board.numbers.forEach((value, index) => {
    if (value === MINE) return;
    board.numbers[index] = neighbors(board, index).filter((near) => board.numbers[near] === MINE).length;
  });
  return board;
}

/** 翻开安全格；空白格像原版扫雷一样连片展开。 */
function openCell(board, start) {
  const queue = [start];
  while (queue.length) {
    const index = queue.pop();
    if (board.cells[index] !== CLOSED) continue;
    board.cells[index] = OPENED;
    if (board.numbers[index] === 0) queue.push(...neighbors(board, index));
  }
}

function explode(ctx, ball, board, index) {
  if (board.cells[index] !== CLOSED) return;
  board.cells[index] = EXPLODED;
  board.minesLeft -= 1;
  for (const near of neighbors(board, index)) {
    if (board.numbers[near] === MINE && board.cells[near] === CLOSED && ctx.rng.next() < CHAIN_CHANCE) {
      board.fuses.push({ index: near, tick: ctx.tick + CHAIN_TICKS });
    }
  }
  const at = cellCenter(board, index);
  signal(ctx, ball, 'mine', at);
  ctx.blast(ball, at, BLAST_RADIUS, MINE_DAMAGE, {
    kind: 'sweeper_mine', variant: 'sweeper_mine', reportHit: true,
  });
  if (ball.alive && dist(ball, at) <= BLAST_RADIUS + BALL_RADIUS) {
    ctx.applyDamage(ball, SELF_DAMAGE, { source: null, kind: 'sweeper_mine' });
  }
}

export const sweeperPlugin = {
  roleKey: 'sweeper',
  tickOrder: 60,
  initRoleState: () => ({ age: 240, board: null }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;

    if (!rs.board) {
      if (!ctx.ready(ball, PERIOD)) return;
      rs.board = dealBoard(ctx);
      ctx.cast(ball);
      signal(ctx, ball, 'deal', ball);
    }

    const { board } = rs;
    for (const fuse of board.fuses.filter((entry) => tick >= entry.tick)) {
      explode(ctx, ball, board, fuse.index);
      if (!ball.alive) return;
    }
    board.fuses = board.fuses.filter((entry) => tick < entry.tick);

    for (const walker of state.balls) {
      if (!isAlive(walker) || walker.phaseUntil > tick) continue;
      const index = cellAt(board, walker);
      if (board.cells[index] !== CLOSED) continue;
      if (board.numbers[index] === MINE) explode(ctx, ball, board, index);
      else openCell(board, index);
      if (!ball.alive) return;
    }

    if (tick >= board.endTick || board.minesLeft === 0) rs.board = null;
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.board = null;
  },
  getTelemetry(ball, ctx) {
    const { board, age } = ball.roleState;
    return {
      kind: 'sweeper',
      minesLeft: board?.minesLeft ?? 0,
      boardTicks: board ? Math.max(0, board.endTick - ctx.tick) : 0,
      castTicksRemaining: board ? 0 : Math.max(0, PERIOD - age),
    };
  },
};
