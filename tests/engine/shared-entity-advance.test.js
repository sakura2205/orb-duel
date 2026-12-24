import test from 'node:test';
import assert from 'node:assert/strict';

import { MatchEngine } from '../../src/engine/MatchEngine.js';

// 霜法冰晶、引力井和传送光束由各自主人推进。同场出现第二名同类施法者
// （真角色或模仿者）时，每个实体每 tick 仍恰好推进一次。
const CASES = [
  {
    key: 'frost',
    collection: 'shards',
    subState: { charge: 0, lastAt: -1, thawedTick: -1 },
    entity: { kind: 'lance', vx: 0, vy: 0, n: 0, targetId: null, lifeTicks: 200 },
    age: (e) => 200 - e.lifeTicks,
  },
  {
    key: 'gravity',
    collection: 'wells',
    subState: { orbit: 0, lastAt: -1 },
    entity: { age: 0, mass: 0, activeTicks: 180, collapseTicks: 54 },
    age: (e) => e.age,
  },
  {
    key: 'portal',
    collection: 'beams',
    subState: {},
    entity: { kind: 'beam', ax: 300, ay: 60, zx: 300, zy: 90, bonus: 0, leftTicks: 240, hitIds: {} },
    age: (e) => 240 - e.leftTicks,
  },
];

const mimicState = (copiedKey, subState) => ({
  age: 0,
  copiedKey,
  copyUntil: 1620,
  switchReadyAt: 1620,
  forceSwitchAt: 2400,
  hasCastSkill: true,
  subState,
  glassHits: {},
});

/** 两名施法者各持有一个实体，站在远离实体的下方角落。 */
function setup({ key, collection, subState, entity }, secondRole) {
  const engine = new MatchEngine({
    width: 900, height: 700, seed: 5, seats: [{ roleKey: key }, { roleKey: secondRole }, { roleKey: 'sword' }],
  });
  engine.dispatch({ type: 'start' });
  const saved = engine.exportState();
  saved.balls.forEach((ball, i) => Object.assign(ball, { x: 100 + 350 * i, y: 600, vx: 0, vy: 0 }));
  if (secondRole === 'mimic') saved.balls[1].roleState = mimicState(key, subState);
  saved.entities[collection] = [1, 2].map((ownerId) => ({
    eid: 9000 + ownerId, ownerId, ownerSlotIndex: ownerId - 1, born: 0, life: 300, x: 300, y: 75, ...structuredClone(entity),
  }));
  engine.importState(saved);
  return engine;
}

for (const item of CASES) {
  for (const secondRole of [item.key, 'mimic']) {
    test(`${item.key} 与 ${secondRole} 同场时，双方的实体每 tick 各推进一次`, () => {
      const engine = setup(item, secondRole);
      const { snapshot } = engine.step(10);
      const mine = snapshot.entities[item.collection].filter((e) => e.eid > 9000);
      assert.deepEqual(mine.map(item.age), [10, 10]);
    });
  }

  test(`${item.key} 阵亡只清理自己的实体，不影响模仿者`, () => {
    const engine = setup(item, 'mimic');
    const saved = engine.exportState();
    Object.assign(saved.balls[0], { hp: 1, x: 420 });
    engine.importState(saved);
    const { snapshot } = engine.step(1);
    assert.equal(snapshot.balls[0].alive, false);
    const owners = snapshot.entities[item.collection].filter((e) => e.eid > 9000).map((e) => e.ownerId);
    assert.deepEqual(owners, [2]);
  });
}
