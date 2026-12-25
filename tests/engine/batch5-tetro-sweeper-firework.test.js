import test from 'node:test';
import assert from 'node:assert/strict';

import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { TETRO_SHAPES, rotateCells } from '../../src/engine/roles/tetro.js';

const TICKS = 360;

function play(id, setup, seed = 7, ticks = TICKS) {
  const engine = MatchEngine.createScenarioEngine(id, { seed });
  if (setup) {
    const saved = engine.exportState();
    setup(saved);
    engine.importState(saved);
  }
  return engine.step(ticks);
}

const damages = (result, kind) => result.events.filter((e) => e.type === 'damage' && e.kind === kind);
const actions = (result, type) => result.events.filter((e) => e.type === type).map((e) => e.action);

function duel(roleKey, seed, ticks) {
  const engine = new MatchEngine({
    seed, width: 1000, height: 520, seats: [{ roleKey }, { roleKey: 'sword' }],
  });
  engine.dispatch({ type: 'start' });
  return engine.step(ticks);
}

test('方块旋转四次复原，且始终保持四格', () => {
  for (const shape of TETRO_SHAPES) {
    let cells = shape;
    for (let i = 0; i < 4; i++) {
      cells = rotateCells(cells);
      assert.equal(new Set(cells.map(String)).size, 4);
    }
    assert.deepEqual(cells.map(String).sort(), shape.map(String).sort());
  }
});

test('方块师：砸中扣 8 且每块只砸一次，触底后直接消失，不留障碍', () => {
  const result = play('tetro:1');
  assert.deepEqual(damages(result, 'tetro_block').map((e) => e.amount), [8]);
  assert.ok(actions(result, 'tetro_drop').includes('land'));
  assert.equal(result.snapshot.balls[0].roleState.crumbles.length, 0);
  assert.equal(result.snapshot.entities.walls.length, 0);
});

test('方块师：目标不在下落列内就不会受伤', () => {
  const result = play('tetro:1', (saved) => { saved.balls[1].x = 250; }, 7, 300);
  assert.equal(damages(result, 'tetro_block').length, 0);
});

test('扫雷师：踩雷扣 8，自己被波及扣 1，翻开的格子不再触发', () => {
  const hit = play('sweeper:1');
  assert.equal(damages(hit, 'sweeper_mine')[0].amount, 8);
  const self = play('sweeper:1', (saved) => {
    const { board } = saved.balls[0].roleState;
    saved.balls[0].x = (6 + 0.5) * board.cellW;
    saved.balls[0].y = board.cellH / 2;
    saved.balls[1].x = 60;
    saved.balls[1].vx = 0;
  }, 7, 60);
  assert.deepEqual(damages(self, 'sweeper_mine').map((e) => [e.targetId, e.amount]), [[self.snapshot.balls[0].id, 1]]);
});

test('扫雷师：离爆心够远不受伤；殉爆会连锁相邻地雷', () => {
  const far = play('sweeper:1', (saved) => {
    saved.balls[1].vx = 0;
    saved.balls[1].x = 575;
  });
  assert.equal(damages(far, 'sweeper_mine').length, 0);
  const chain = play('sweeper:2');
  assert.ok(actions(chain, 'sweeper_mine').filter((action) => action === 'mine').length >= 2);
});

test('扫雷师：新雷区里各球脚下及周围一圈都没有雷', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { snapshot } = duel('sweeper', seed, 121);
    const { board } = snapshot.balls[0].roleState;
    assert.ok(board.minesLeft > 0);
    for (const ball of snapshot.balls) {
      const col = Math.floor(ball.x / board.cellW);
      const row = Math.floor(ball.y / board.cellH);
      assert.notEqual(board.numbers[row * board.cols + col], -1, `seed ${seed}`);
    }
  }
});

test('烟花师：同一朵最多命中同一敌人 3 次，目标在花外不受伤', () => {
  const hits = damages(play('firework:1'), 'firework_spark');
  assert.ok(hits.length >= 1 && hits.length <= 3, `${hits.length} hits`);
  assert.ok(hits.every((e) => e.amount === 5));

  const missed = play('firework:1', (saved) => {
    saved.balls[1].x = 560;
    saved.balls[0].roleState.rockets[0].fuseTicks = 1;
  }, 7, 200);
  assert.equal(damages(missed, 'firework_spark').length, 0);
});

test('烟花师：空一轮运气加两成半，打中后重置；运气满时有一枚飞向敌人附近，但不保证打中', () => {
  const launch = (seed, state) => {
    const engine = new MatchEngine({ seed, width: 1000, height: 520, seats: [{ roleKey: 'firework' }, { roleKey: 'sword' }] });
    engine.dispatch({ type: 'start' });
    const saved = engine.exportState();
    Object.assign(saved.balls[0].roleState, { age: 299, ...state });
    engine.importState(saved);
    return { engine, balls: engine.step(1).snapshot.balls };
  };
  const luckOf = (state) => launch(1, state).balls[0].roleState.luck;
  assert.equal(luckOf({ luck: 0, hasScored: false }), 0.25);
  assert.equal(luckOf({ luck: 1, hasScored: false }), 1);
  assert.equal(luckOf({ luck: 0.75, hasScored: true }), 0);

  let near = 0;
  let missed = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const { engine, balls: [me, foe] } = launch(seed, { luck: 1, hasScored: false });
    const [{ vx, vy, fuseTicks, x, y }] = me.roleState.rockets;
    if (Math.hypot(x + (vx * fuseTicks) / 120 - foe.x, y + (vy * fuseTicks) / 120 - foe.y) <= 130) near += 1;
    if (!engine.step(280).events.some((e) => e.type === 'skill_hit' && e.kind === 'firework_spark')) missed += 1;
  }
  assert.ok(near >= 22, `只有 ${near} 次飞向敌人附近`);
  assert.ok(missed > 0, '仍然可以躲开');
});

test('烟花师：哑弹被踩中爆炸扣 14，没人碰就自行消失', () => {
  const stepped = play('firework:2', null, 7, 200);
  assert.deepEqual(damages(stepped, 'firework_dud').map((e) => e.amount), [14]);
  const ignored = play('firework:2', (saved) => {
    saved.balls[1].vx = 0;
    saved.balls[0].roleState.duds[0].born = -835;
  }, 7, 60);
  assert.equal(damages(ignored, 'firework_dud').length, 0);
  assert.equal(ignored.snapshot.balls[0].roleState.duds.length, 0);
});

test('三个新角色：同种子完全复现，不同种子走向不同', () => {
  for (const roleKey of ['tetro', 'sweeper', 'firework']) {
    const first = duel(roleKey, 11, 1200);
    assert.deepEqual(duel(roleKey, 11, 1200), first, roleKey);
    assert.notDeepEqual(duel(roleKey, 12, 1200).snapshot.balls, first.snapshot.balls, roleKey);
  }
});
