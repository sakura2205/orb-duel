// 步进编排（阶段 2.1 引擎内核）。
// stepOnce(ctx) 等价复刻基线 step() + expansionStep() 的相位顺序：
// tick++ 后按统一调度表执行——全局子系统阶段（魅惑/火花/吸血结算等模块级函数）与
// 插件 per-ball 相位（onTick）按 order 升序混排（同 order 全局先），引擎管线
// （移动+碰撞 order 35、投射物 fly order 260）作为内置阶段穿插其中，末尾结算熔岩与道具，车轮战换人后裁决胜负。
import { advanceLava } from '../rules/lava.js';
import { updatePickups } from '../rules/pickups.js';
import { burnOnLava } from '../rules/terrain.js';
import { evaluateVictory } from '../rules/victory.js';
import { holdGround, moveBalls } from './movement.js';
import { resolveCollisions } from './collisions.js';
import { fly } from './entities.js';
import { fieldReserves } from './relay.js';
import { getGlobalPhases } from '../roles/index.js';

/** 引擎内置管线的调度序位（穿插在吸血结算 30 与传送门 40 之间 / 步末 260）。 */
const MOVE_COLLIDE_ORDER = 35;
const FLY_ORDER = 260;

/** 移动 + 碰撞（等价基线 moveBalls() → resolveCollisions() 相邻调用）。 */
function moveAndCollide(ctx) {
  moveBalls(ctx);
  resolveCollisions(ctx);
}

/** 插件 per-ball 相位：遍历该角色全部存活球按 slotIndex 顺序调用 onTick。 */
function makePluginPhase(plugin) {
  return (ctx) => {
    for (const ball of ctx.state.balls) {
      if (ball.alive && ball.roleKey === plugin.roleKey) {
        plugin.onTick(ball, ctx);
      }
    }
  };
}

/** 构建统一调度表：全局阶段 + 插件相位 + 内置管线，按 order 升序（同 order 全局先）。 */
function buildSchedule(state) {
  const schedule = [];
  for (const { order, run } of getGlobalPhases()) {
    schedule.push({ key: order * 2, run });
  }
  for (const plugin of Object.values(state.plugins)) {
    if (plugin.onTick && plugin.tickOrder != null) {
      schedule.push({ key: plugin.tickOrder * 2 + 1, run: makePluginPhase(plugin) });
    }
  }
  schedule.push({ key: MOVE_COLLIDE_ORDER * 2, run: moveAndCollide });
  schedule.push({ key: FLY_ORDER * 2, run: fly });
  schedule.sort((a, b) => a.key - b.key);
  return schedule;
}

/**
 * 推进一个 tick。仅由 MatchEngine.step 在 mode === 'running' 时调用。
 * 顺序严格等价基线，调度表每个 tick 重建（纯函数式，避免隐藏状态）。
 */
export function stepOnce(ctx) {
  const { state } = ctx;
  state.tick += 1;
  for (const phase of buildSchedule(state)) {
    phase.run(ctx);
  }
  advanceLava(ctx);
  burnOnLava(ctx);
  updatePickups(ctx);
  holdGround(state);
  // 先换人再裁决：还有候补的队伍不算出局
  fieldReserves(ctx);
  // 胜负裁决：存活阵营数 < 2 即终局（等价基线 < 2 球存活判定）
  const outcome = evaluateVictory(state);
  if (outcome.ended && state.mode !== 'ended') {
    state.mode = 'ended';
    state.winnerFactionId = outcome.winnerFactionId;
    state.winnerBallId = outcome.winnerBallId;
    state.isDraw = outcome.isDraw;
    ctx.emit('match_ended', {
      winnerFactionId: outcome.winnerFactionId,
      winnerBallId: outcome.winnerBallId,
      isDraw: outcome.isDraw,
    });
  }
}
