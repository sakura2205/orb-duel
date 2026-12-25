import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveArena } from '../../src/config/custom-map.js';
import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { edgesOf, isInside } from '../../src/engine/rules/arena.js';

const NEW_ROLES = ['train', 'cat', 'doll', 'frog', 'spider'];

function edit(engine, setup) {
  const saved = engine.exportState();
  setup(saved.balls);
  engine.importState(saved);
  return engine;
}

const scenario = (id, setup = () => {}) => edit(MatchEngine.createScenarioEngine(id, { seed: 7 }), setup);

function duel(roleKey, seed, setup = () => {}, options = {}) {
  const engine = new MatchEngine({
    seed, width: 1000, height: 520, seats: [{ roleKey }, { roleKey: 'sword' }], ...options,
  });
  engine.dispatch({ type: 'start' });
  return edit(engine, setup);
}

const sturdy = (balls) => balls.forEach((ball) => Object.assign(ball, { hp: 9999, maxHp: 9999 }));
const damages = (result, kind) => result.events.filter((e) => e.type === 'damage' && e.kind === kind);
const actions = (result, type) => result.events.filter((e) => e.type === type).map((e) => e.action);
const stateOf = (result) => result.snapshot.balls[0].roleState;

test('火车司机：铁轨随机，先预警再发车，每趟多挂一节', () => {
  const tracks = [1, 2, 3].map((seed) => {
    const engine = duel('train', seed, sturdy);
    const laid = engine.step(150);
    assert.ok(actions(laid, 'train_run').includes('lay'));
    assert.equal(stateOf(laid).train.length, 0);
    const { departAt, track } = stateOf(laid);
    assert.ok(departAt - laid.snapshot.tick >= 90);
    assert.equal(stateOf(engine.step(840)).cars > 3, true);
    return JSON.stringify(track);
  });
  assert.equal(new Set(tracks).size, 3);
  const full = scenario('train:1', ([me]) => { me.roleState.cars = 10; }).step(400);
  assert.equal(full.snapshot.balls[0].telemetry.cars, 10);
});

test('火车司机：撞飞敌人，自己每趟只搭一次车', () => {
  const engine = scenario('train:1');
  let crash;
  do crash = engine.step(1); while (!actions(crash, 'train_run').includes('crash'));
  assert.equal(damages(crash, 'train_car')[0].amount, 16);
  assert.ok(crash.snapshot.balls[1].vx > 0 && crash.snapshot.balls[1].status.pushTicks > 0);
  const ride = scenario('train:2').step(130);
  assert.equal(actions(ride, 'train_run').filter((action) => action === 'ride').length, 1);
  assert.ok(ride.snapshot.balls[0].x > 400);
  assert.equal(ride.snapshot.balls[0].hp, ride.snapshot.balls[0].maxHp);
});

test('猫奴：四种心情随机出现，不连着重复，猫一直待在场内', () => {
  const engine = duel('cat', 4, sturdy);
  const moods = [];
  for (let i = 0; i < 900; i++) {
    const { mood, since, x, y } = stateOf(engine.step(10)).cat;
    assert.ok(x >= 17 && x <= 983 && y >= 17 && y <= 503);
    if (moods.at(-1)?.since !== since) moods.push({ mood, since });
  }
  assert.equal(new Set(moods.map(({ mood }) => mood)).size, 4);
  moods.forEach(({ mood }, i) => assert.notEqual(mood, moods[i - 1]?.mood));
});

test('猫奴：踩醒会炸毛挠人，花瓶碎成十片，撸猫多半回血', () => {
  const woken = scenario('cat:1').step(200);
  assert.ok(actions(woken, 'cat_mood').includes('frenzy'));
  assert.equal(damages(woken, 'cat_scratch')[0].amount, 17);
  assert.equal(stateOf(scenario('cat:0').step(79)).shards.length, 10);
  const petted = { purr: 0, grumpy: 0 };
  for (let seed = 1; seed <= 40; seed++) {
    const result = duel('cat', seed, ([me, foe]) => {
      Object.assign(me, { x: 200, y: 200, vx: 0, vy: 0, hp: 50 });
      Object.assign(foe, { x: 900, y: 450, vx: 0, vy: 0 });
      me.roleState.cat = { x: 210, y: 200, vx: 0, vy: 0, mood: 'nap', since: 0, until: 9999 };
    }).step(2);
    for (const action of actions(result, 'cat_mood')) petted[action] += 1;
    assert.equal(result.snapshot.balls[0].hp, actions(result, 'cat_mood')[0] === 'purr' ? 56 : 48);
  }
  assert.ok(petted.grumpy > 0 && petted.purr > petted.grumpy);
});

test('套娃：每掉四分之一血脱一层，最多脱三层，越小越快越难打中', () => {
  const layersAt = (hp) => {
    const result = duel('doll', 3, ([me]) => { me.hp = hp; }).step(1);
    return { left: result.snapshot.balls[0].telemetry.layers, shells: stateOf(result).rollers.length };
  };
  assert.deepEqual(layersAt(112), { left: 4, shells: 0 });
  assert.deepEqual(layersAt(84), { left: 3, shells: 2 });
  assert.deepEqual(layersAt(10), { left: 1, shells: 6 });
  const smallest = scenario('doll:2').step(1).snapshot.balls[0];
  assert.ok(Math.hypot(smallest.vx, smallest.vy) > 0);
  const dodges = Array.from({ length: 30 }, (_, seed) => actions(duel('doll', seed + 1, ([me]) => {
    Object.assign(me, { maxHp: 40000, hp: 9000 });
    me.roleState.layer = 3;
  }).step(3000), 'doll_split').filter((action) => action === 'dodge').length);
  assert.ok(dodges.some((count) => count > 0));
});

test('套娃：滚出的壳撞到敌人就碎', () => {
  const result = scenario('doll:1').step(120);
  assert.equal(damages(result, 'doll_shell')[0].amount, 12);
  assert.ok(actions(result, 'doll_split').includes('crack'));
});

test('跳跳蛙：空中碰不到，仍留在场内，落地震伤附近敌人', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const engine = duel('frog', seed, sturdy);
    let airborne = 0;
    for (let i = 0; i < 1500; i++) {
      const { events, snapshot: { balls: [me] } } = engine.step(1);
      assert.ok(me.x >= 27.9 && me.x <= 972.1 && me.y >= 27.9 && me.y <= 492.1);
      if (!(me.telemetry.airTicks > 1)) continue;
      airborne += 1;
      assert.equal(events.some((e) => e.type === 'damage' && e.targetId === me.id), false);
    }
    assert.ok(airborne > 100);
  }
  const landed = scenario('frog:1').step(60);
  assert.equal(damages(landed, 'frog_splash')[0].amount, 17);
  assert.equal(stateOf(landed).pads.length, 1);
});

test('跳跳蛙：踩到荷叶立刻连跳，水花更疼', () => {
  const engine = scenario('frog:2');
  const events = [];
  for (let i = 0; i < 60; i++) events.push(...actions(engine.step(1), 'frog_leap'));
  assert.equal(events[0], 'chain');
  assert.equal(engine.snapshot().balls[0].telemetry.chain, 1);
});

test('蜘蛛：撞墙拉丝，碰丝减速，五次后断开', () => {
  const spun = scenario('spider:0').step(400);
  assert.ok(stateOf(spun).threads.length >= 2);
  const caught = scenario('spider:1').step(150);
  assert.equal(damages(caught, 'spider_silk')[0].amount, 2);
  assert.ok(caught.events.some((e) => e.type === 'damage' && e.targetId === caught.snapshot.balls[1].id));
  const worn = scenario('spider:1', ([me, foe]) => {
    Object.assign(foe, { x: 390, y: 110, vx: 0, vy: 0 });
    me.roleState.threads[0].strength = 1;
  }).step(2);
  assert.equal(stateOf(worn).threads.length, 1);
});

test('蜘蛛：丝围成圈后收网，只伤网里的人', () => {
  const inside = scenario('spider:2').step(80);
  assert.equal(damages(inside, 'spider_net')[0].amount, 20);
  const outside = scenario('spider:2', ([, foe]) => Object.assign(foe, { x: 200, y: 190 })).step(80);
  assert.equal(damages(outside, 'spider_net').length, 0);
  const closed = [1, 2, 3, 4].some((seed) => actions(duel('spider', seed, sturdy).step(3000), 'spider_web').includes('snap'));
  assert.ok(closed);
});

test('五个角色：同种子完全复现，非矩形地图里也能打完整场', () => {
  for (const roleKey of NEW_ROLES) {
    const run = () => {
      const engine = duel(roleKey, 9);
      return JSON.stringify([engine.step(2400).snapshot, engine.exportState()]);
    };
    assert.equal(run(), run());
    const size = { mapKey: 'hexagon', width: 1000, height: 520 };
    const engine = duel(roleKey, 5, sturdy, size);
    const edges = edgesOf(resolveArena(size).outline);
    for (let i = 0; i < 60; i++) {
      const [me] = engine.step(60).snapshot.balls;
      const { cat = null, rollers = [], pads = [] } = me.roleState;
      for (const { x, y } of [me, ...(cat ? [cat] : []), ...rollers, ...pads]) assert.ok(isInside(edges, x, y), roleKey);
    }
  }
});
