// 耐久测试的公共部分：对局推进、终局断言与分片任务。
import assert from 'node:assert/strict';
import { MatchEngine } from '../../../src/engine/MatchEngine.js';
import { ROLE_CATALOG } from '../../../src/config/catalog.js';
import { BALL_RADIUS } from '../../../src/config/constants.js';

export const ROLE_KEYS = ROLE_CATALOG.map((meta) => meta.key);
const MAX_TICKS = 36000;

/** 推进到终局（或 guard 上限）；返回末次快照。 */
export function runToFinish(engine) {
  let snapshot = engine.snapshot();
  while (snapshot.mode === 'running' && snapshot.tick < MAX_TICKS) {
    snapshot = engine.step(120).snapshot;
  }
  return snapshot;
}

export function assertFiniteEnd(snapshot, label) {
  assert.equal(snapshot.mode, 'ended', `${label} 必须正常结束`);
  const survivors = snapshot.balls.filter((ball) => ball.alive && ball.hp > 0);
  assert.ok(survivors.length <= 1, `${label} 结束时存活必须 ≤1，实际 ${survivors.length}`);
  for (const ball of snapshot.balls) {
    const value = ball.x + ball.y + ball.vx + ball.vy + ball.hp;
    assert.ok(Number.isFinite(value), `${label} 出现 NaN/Infinity（ball ${ball.id}）`);
    assert.ok(ball.hp >= 0 && ball.hp <= ball.maxHp, `${label} 血量越界（ball ${ball.id}）`);
  }
}

/** 开局即无重叠（出生点布局契约）。 */
function assertNoOverlap(balls, label) {
  for (const a of balls) {
    for (const b of balls) {
      if (a.id === b.id) continue;
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 2 * BALL_RADIUS, `${label}开局重叠`);
    }
  }
}

/** 单挑与同角色轮换三球混战的第 shard 片；返回本片局数。 */
export function runDuels({ shard, shards }) {
  const n = ROLE_KEYS.length;
  let matches = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      if ((i + j) % shards !== shard) continue;
      const seats = i === j
        ? [ROLE_KEYS[i], ROLE_KEYS[(i + 4) % n], ROLE_KEYS[(i + 8) % n]].map((roleKey) => ({ roleKey }))
        : [{ roleKey: ROLE_KEYS[i] }, { roleKey: ROLE_KEYS[j] }];
      const engine = new MatchEngine({ seats, seed: 1 });
      engine.dispatch({ type: 'start' });
      assertFiniteEnd(runToFinish(engine), seats.map((s) => s.roleKey).join(' vs '));
      matches += 1;
    }
  }
  return matches;
}

/** 指定场地上 4～8 球的旋转阵容；返回局数。 */
export function runArena({ width, height }) {
  let matches = 0;
  for (let count = 4; count <= 8; count++) {
    for (let j = 0; j < ROLE_KEYS.length; j++) {
      const seats = Array.from({ length: count }, (_, i) => ({
        roleKey: ROLE_KEYS[(i * 3 + j) % ROLE_KEYS.length],
      }));
      const label = `${width}x${height} #${j} ${count} 球`;
      const engine = new MatchEngine({ width, height, seats, seed: 2 });
      engine.dispatch({ type: 'start' });
      assertNoOverlap(engine.snapshot().balls, label);
      assertFiniteEnd(runToFinish(engine), label);
      matches += 1;
    }
  }
  return matches;
}
