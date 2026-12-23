// 全量压测（阶段 2.1 引擎内核第 ④ 层验证）。
// 等价基线 battle.test.js 的两场大规模扫描并扩容到 25 角色全集：
// ① 25×25 单挑 + 同角色轮换 3 球混战（固定种子，全部正常结束、存活 ≤1、零 NaN）；
// ② 1000×520 / 520×1000 / 350×350 三种场地 × 4~8 球旋转阵容（正常开局与结束）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { ROLE_CATALOG } from '../../src/config/catalog.js';
import { BALL_RADIUS } from '../../src/config/constants.js';

const ROLE_KEYS = ROLE_CATALOG.map((meta) => meta.key);
const MAX_TICKS = 36000;

/** 推进到终局（或 guard 上限）；返回末次快照。 */
function runToFinish(engine) {
  let snapshot = engine.snapshot();
  while (snapshot.mode === 'running' && snapshot.tick < MAX_TICKS) {
    snapshot = engine.step(120).snapshot;
  }
  return snapshot;
}

function assertFiniteEnd(snapshot, label) {
  assert.equal(snapshot.mode, 'ended', `${label} 必须正常结束`);
  const survivors = snapshot.balls.filter((ball) => ball.alive && ball.hp > 0);
  assert.ok(survivors.length <= 1, `${label} 结束时存活必须 ≤1，实际 ${survivors.length}`);
  for (const ball of snapshot.balls) {
    const value = ball.x + ball.y + ball.vx + ball.vy + ball.hp;
    assert.ok(Number.isFinite(value), `${label} 出现 NaN/Infinity（ball ${ball.id}）`);
    assert.ok(ball.hp >= 0 && ball.hp <= ball.maxHp, `${label} 血量越界（ball ${ball.id}）`);
  }
}

test('传送门施法者在光束结算中阵亡时，可安全清空光束并完成对战', () => {
  const seats = ['dice', 'sword', 'shield', 'portal', 'puppet', 'wind'].map((roleKey) => ({ roleKey }));
  const engine = new MatchEngine({ seats, seed: 90140 });
  engine.dispatch({ type: 'start' });
  assertFiniteEnd(runToFinish(engine), '光束反伤');
});

test('固定种子跑完 25 角色全部单挑与同角色轮换三球混战', () => {
  const n = ROLE_KEYS.length;
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      const seats = i === j
        ? [ROLE_KEYS[i], ROLE_KEYS[(i + 4) % n], ROLE_KEYS[(i + 8) % n]].map((roleKey) => ({ roleKey }))
        : [{ roleKey: ROLE_KEYS[i] }, { roleKey: ROLE_KEYS[j] }];
      const engine = new MatchEngine({ seats, seed: 1 });
      engine.dispatch({ type: 'start' });
      assertFiniteEnd(runToFinish(engine), `${seats.map((s) => s.roleKey).join(' vs ')}`);
    }
  }
});

test('横竖场地和最小正方形下，4 到 8 球可正常开局并结束', () => {
  for (const [width, height] of [[1000, 520], [520, 1000], [350, 350]]) {
    for (let count = 4; count <= 8; count++) {
      for (let j = 0; j < ROLE_KEYS.length; j++) {
        const seats = Array.from({ length: count }, (_, i) => ({
          roleKey: ROLE_KEYS[(i * 3 + j) % ROLE_KEYS.length],
        }));
        const engine = new MatchEngine({ width, height, seats, seed: 2 });
        engine.dispatch({ type: 'start' });
        const opening = engine.snapshot();
        // 开局即无重叠（出生点布局契约）
        for (const a of opening.balls) {
          for (const b of opening.balls) {
            if (a.id !== b.id) {
              assert.ok(
                Math.hypot(a.x - b.x, a.y - b.y) > 2 * BALL_RADIUS,
                `${width}x${height} ${count} 球开局重叠`,
              );
            }
          }
        }
        assertFiniteEnd(runToFinish(engine), `${width}x${height} #${j} ${count} 球`);
      }
    }
  }
});
