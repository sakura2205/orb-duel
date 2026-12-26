import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveArena } from '../../src/config/custom-map.js';
import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { edgesOf, isInside } from '../../src/engine/rules/arena.js';

const NEW_ROLES = ['snow', 'weather'];
const WEATHERS = ['rain', 'gale', 'storm', 'rainbow', 'tailwind'];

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

const damages = (result, kind) => result.events.filter((e) => e.type === 'damage' && e.kind === kind);
const actions = (result, type) => result.events.filter((e) => e.type === type).map((e) => e.action);
const stateOf = (result) => result.snapshot.balls[0].roleState;

/** 让天气师保持在指定天气，对手停在指定位置。 */
const weatherDuel = (weather, seed, foe = {}) => duel('weather', seed, ([me, other]) => {
  Object.assign(me.roleState, { weather, level: 2, age: 0, since: 0, wind: 0 });
  Object.assign(other, foe);
});

test('雪球：滚动越远越大，停着不长，最大 10 级', () => {
  const rolling = scenario('snow:0').step(240);
  assert.ok(stateOf(rolling).size > 1);
  const still = scenario('snow:0', ([me]) => Object.assign(me, { vx: 0, vy: 0 })).step(240);
  assert.equal(stateOf(still).size, 0);
  const huge = scenario('snow:0', ([me]) => { me.roleState.size = 9.9; }).step(60);
  assert.equal(stateOf(huge).size, 10);
  assert.deepEqual(actions(huge, 'snow_roll'), ['giant']);
});

test('雪球：越大撞人越疼，撞飞敌人并掉一半雪', () => {
  const hitWith = (size) => {
    const engine = scenario('snow:1', ([me]) => { me.roleState.size = size; });
    let result;
    do result = engine.step(1); while (!actions(result, 'snow_roll').includes('smash'));
    return result;
  };
  const big = hitWith(10);
  assert.equal(damages(big, 'snow_smash')[0].amount, 9);
  assert.ok(damages(hitWith(2), 'snow_smash')[0].amount < 7);
  assert.equal(stateOf(big).size, 5);
  assert.ok(stateOf(big).piles.length > 0);
  assert.ok(big.snapshot.balls[1].status.pushTicks > 0);
});

test('雪球：雪壳挡下一半伤害并掉级，没有雪就挡不住', () => {
  // 用踩哑弹的方式从外部造成 14 点伤害。
  const blast = (size) => {
    const engine = new MatchEngine({ seed: 3, width: 1000, height: 520, seats: [{ roleKey: 'snow' }, { roleKey: 'firework' }] });
    engine.dispatch({ type: 'start' });
    edit(engine, ([me, foe]) => {
      Object.assign(me, { x: 200, y: 200, vx: 0, vy: 0 });
      Object.assign(foe, { x: 800, y: 400, vx: 0, vy: 0 });
      me.roleState.size = size;
      Object.assign(foe.roleState, { age: 0, duds: [{ x: 200, y: 200, angle: 0, hue: 0, born: -600 }] });
    });
    const result = engine.step(1);
    return { amount: damages(result, 'firework_dud')[0].amount, size: stateOf(result).size };
  };
  assert.deepEqual(blast(10), { amount: 7, size: 3 });
  assert.deepEqual(blast(0), { amount: 14, size: 0 });
});

test('雪球：雪堆减速敌人，自己滚过去能捡回来', () => {
  const result = scenario('snow:2').step(200);
  assert.ok(actions(result, 'snow_roll').includes('gather'));
  const engine = scenario('snow:2');
  let slowed = false;
  for (let i = 0; i < 300 && !slowed; i++) slowed = engine.step(1).snapshot.balls[1].status.slowTicks > 0;
  assert.ok(slowed);
});

test('天气师：每 5 秒换天气，不连着重复，换得越多伤害越高', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 6; seed++) {
    const engine = duel('weather', seed, (balls) => balls.forEach((ball) => Object.assign(ball, { hp: 9999, maxHp: 9999 })));
    const sequence = actions(engine.step(6000), 'weather_shift').filter((action) => WEATHERS.includes(action));
    assert.ok(sequence.length >= 8);
    sequence.forEach((weather, i) => {
      assert.notEqual(weather, sequence[i - 1]);
      seen.add(weather);
    });
    assert.equal(engine.snapshot().balls[0].telemetry.level, sequence.length);
  }
  assert.deepEqual([...seen].sort(), [...WEATHERS].sort());
  const boltAt = (level) => damages(scenario('weather:1', ([me]) => { me.roleState.level = level; }).step(86), 'weather_bolt').at(-1).amount;
  assert.equal(boltAt(20) - boltAt(0), 5);
});

test('天气师：暴雨减速、大风吹偏、彩虹回血、顺风加速', () => {
  assert.ok(weatherDuel('rain', 1).step(5).snapshot.balls[1].status.slowTicks > 0);

  const [, blown] = weatherDuel('gale', 1, { x: 300, y: 260, vx: 0, vy: 320 }).step(40).snapshot.balls;
  assert.ok(blown.vx > 60, '风往右吹，去向偏右');
  assert.ok(Math.abs(Math.hypot(blown.vx, blown.vy) - 320) < 1, '快慢不变');

  const hurt = edit(weatherDuel('rainbow', 1), ([me]) => { me.hp = 50; }).step(130);
  assert.equal(hurt.events.filter((e) => e.type === 'heal').reduce((sum, e) => sum + e.amount, 0), 4);

  const travelled = (weather) => {
    const engine = edit(weatherDuel(weather, 1, { x: 900, y: 460 }), ([me]) => Object.assign(me, { x: 100, y: 100, vx: 320, vy: 0 }));
    return engine.step(60).snapshot.balls[0].x - 100;
  };
  const boost = travelled('tailwind') / travelled('storm');
  assert.ok(Math.abs(boost - 2.04) < 0.03, `2 级顺风 ${boost} 倍速`);
});

test('天气师：落雷先预警再落下，位置随机，走开就打不到', () => {
  const early = scenario('weather:1').step(70);
  assert.equal(damages(early, 'weather_bolt').length, 0);
  const hit = scenario('weather:1').step(86);
  assert.equal(damages(hit, 'weather_bolt')[0].amount, 6);
  const dodged = scenario('weather:1', ([, foe]) => Object.assign(foe, { x: 300, y: 190 })).step(86);
  assert.equal(damages(dodged, 'weather_bolt').length, 0);
});

test('两个新角色：虚化中的敌人不受任何影响', () => {
  const cases = { 'snow:1': 'snow_smash', 'weather:1': 'weather_bolt', 'weather:2': 'weather_leaf' };
  for (const [id, kind] of Object.entries(cases)) {
    const result = scenario(id, ([, foe]) => { foe.phaseUntil = 9999; }).step(120);
    assert.equal(damages(result, kind).length, 0, id);
  }
});

test('两个新角色：同种子完全复现，中途存档后结果一致', () => {
  for (const roleKey of NEW_ROLES) {
    const first = duel(roleKey, 11).step(1200);
    assert.deepEqual(duel(roleKey, 11).step(1200), first, roleKey);
    const engine = duel(roleKey, 11);
    engine.step(600);
    edit(engine, () => {});
    assert.deepEqual(engine.step(600).snapshot.balls, first.snapshot.balls, roleKey);
  }
});

test('两个新角色：非矩形地图上雪堆与落点都不出界', () => {
  for (const mapKey of ['circle', 'hexagon', 'diamond', 'triangle']) {
    for (const roleKey of NEW_ROLES) {
      const engine = duel(roleKey, 3, () => {}, { mapKey });
      const { width, height } = engine.snapshot();
      const edges = edgesOf(resolveArena({ mapKey, width, height }).outline);
      for (let i = 0; i < 20; i++) {
        const { piles = [], drops = [] } = stateOf(engine.step(60));
        for (const { x, y } of [...piles, ...drops]) assert.ok(isInside(edges, x, y), `${mapKey} ${roleKey}`);
      }
    }
  }
});
