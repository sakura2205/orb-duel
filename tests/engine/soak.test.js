// 全量压测（阶段 2.1 引擎内核第 ④ 层验证），覆盖目录中的全部角色：
// ① 全角色单挑 + 同角色轮换 3 球混战（固定种子，全部正常结束、存活 ≤1、零 NaN）；
// ② 1000×520 / 520×1000 / 350×350 三种场地 × 4~8 球旋转阵容（正常开局与结束）。
// 对局互相独立，分片放进 worker 并行执行；局数断言保证分片没有漏跑。
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { assertFiniteEnd, ROLE_KEYS, runToFinish } from './support/soak.js';

const DUEL_SHARDS = 3;
const ARENAS = [[1000, 520], [520, 1000], [350, 350]];
const BALL_COUNTS = 5; // 4～8 球

function runInWorker(workerData) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./support/soak-worker.js', import.meta.url), { workerData });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => reject(new Error(`耐久测试 worker 未回报结果（exit ${code}）`)));
  });
}

test('传送门施法者在光束结算中阵亡时，可安全清空光束并完成对战', () => {
  const seats = ['dice', 'sword', 'shield', 'portal', 'puppet', 'wind'].map((roleKey) => ({ roleKey }));
  const engine = new MatchEngine({ seats, seed: 90140 });
  engine.dispatch({ type: 'start' });
  assertFiniteEnd(runToFinish(engine), '光束反伤');
});

describe('耐久对局', { concurrency: true }, () => {
  test('固定种子跑完全部角色单挑与同角色轮换三球混战', async () => {
    const shards = Array.from({ length: DUEL_SHARDS }, (_, shard) => runInWorker({
      task: 'duels', shard, shards: DUEL_SHARDS,
    }));
    const matches = (await Promise.all(shards)).reduce((sum, count) => sum + count, 0);
    assert.equal(matches, (ROLE_KEYS.length * (ROLE_KEYS.length + 1)) / 2);
  });

  for (const [width, height] of ARENAS) {
    test(`${width}×${height} 场地下，4 到 8 球可正常开局并结束`, async () => {
      assert.equal(await runInWorker({ task: 'arena', width, height }), ROLE_KEYS.length * BALL_COUNTS);
    });
  }
});
