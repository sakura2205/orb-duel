import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveArena } from '../../src/config/custom-map.js';
import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { edgesOf, isInside } from '../../src/engine/rules/arena.js';

const NEW_ROLES = ['snake', 'cue', 'paint', 'chef', 'drum'];

function scenario(id, setup, seed = 7) {
  const engine = MatchEngine.createScenarioEngine(id, { seed });
  if (setup) {
    const saved = engine.exportState();
    setup(saved.balls);
    engine.importState(saved);
  }
  return engine;
}

function duel(roleKey, seed, options = {}) {
  const engine = new MatchEngine({
    seed, width: 1000, height: 520, seats: [{ roleKey }, { roleKey: 'sword' }], ...options,
  });
  engine.dispatch({ type: 'start' });
  return engine;
}

const damages = (result, kind) => result.events.filter((e) => e.type === 'damage' && e.kind === kind);
const actions = (result, type) => result.events.filter((e) => e.type === type).map((e) => e.action);
const stateOf = (result) => result.snapshot.balls[0].roleState;

test('贪吃蛇：吃一颗豆子长一节', () => {
  const result = scenario('snake:0').step(130);
  assert.equal(actions(result, 'snake_body').filter((action) => action === 'eat').length, 3);
  assert.equal(stateOf(result).length, 9);
});

test('贪吃蛇：身长没有上限，每一节都会沿走过的路线拖出来', () => {
  const engine = scenario('snake:0', ([me]) => {
    me.roleState.length = 60;
    me.roleState.beans = Array.from({ length: 10 }, () => ({ x: me.x, y: me.y, color: 0 }));
  });
  assert.equal(actions(engine.step(1), 'snake_body').filter((action) => action === 'eat').length, 10);
  let longest = 0;
  for (let i = 0; i < 1800 && longest < 70; i++) {
    const { roleState } = engine.step(1).snapshot.balls[0];
    longest = Math.max(longest, roleState.body.length);
  }
  assert.ok(longest >= 70, `身体只拖出 ${longest} 节`);
});

test('贪吃蛇：身体越长撞得越疼，断掉的几节全部变成豆子', () => {
  const engine = scenario('snake:1');
  const before = engine.snapshot().balls[0].roleState.length;
  let result;
  do result = engine.step(1); while (!actions(result, 'snake_body').includes('cut'));
  const { length, beans, body } = stateOf(result);
  assert.equal(damages(result, 'snake_body')[0].amount, 15 + before / 2);
  assert.ok(length < before);
  assert.equal(body.length, length);
  assert.ok(beans.length >= before - length);
  const short = scenario('snake:1', ([me]) => { me.roleState.length = 6; }).step(200);
  assert.equal(damages(short, 'snake_body')[0]?.amount ?? 18, 18);
});

test('贪吃蛇：传送后身体从新位置重新拖出来，不会横跨全场', () => {
  const engine = duel('snake', 5);
  engine.step(200);
  const saved = engine.exportState();
  saved.balls[0].x = saved.balls[0].x > 500 ? 60 : 940;
  engine.importState(saved);
  assert.equal(stateOf(engine.step(1)).body.length, 0);
});

test('台球手：彩球按号码伤人，打中就离场', () => {
  const result = scenario('cue:2').step(120);
  assert.deepEqual(damages(result, 'cue_ball').map((e) => e.amount), [8]);
  assert.equal(stateOf(result).shots.length, 0);
});

test('台球手：弹回来的彩球撞到自己没有伤害', () => {
  const engine = scenario('cue:2', ([me, foe]) => {
    Object.assign(me.roleState.shots[0], { x: 260, y: 110, vx: -800, vy: 0 });
    foe.x = 560;
    foe.y = 40;
  });
  const { hp } = engine.snapshot().balls[0];
  const result = engine.step(60);
  assert.equal(result.snapshot.balls[0].hp, hp);
  assert.ok(stateOf(result).shots[0].vx > 0, '撞到自己后弹开');
});

test('台球手：每堆六颗、号码不重复，且一定有黑 8', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const engine = duel('cue', seed);
    let shots;
    do ({ shots } = stateOf(engine.step(1))); while (!shots.length);
    const numbers = shots.map(({ number }) => number);
    assert.equal(new Set(numbers).size, 6);
    assert.ok(numbers.includes(8));
  }
});

test('台球手：彩球摆在前进方向的正前方，前方是墙就等有空地再摆', () => {
  const racks = [];
  for (let seed = 1; seed <= 12; seed++) {
    const engine = duel('cue', seed);
    for (let tick = 0; tick < 900; tick++) {
      const result = engine.step(1);
      const rack = result.events.find((e) => e.type === 'cue_shot' && e.action === 'rack');
      if (!rack) continue;
      const [me] = result.snapshot.balls;
      const [dx, dy] = [rack.x - me.x, rack.y - me.y];
      const distance = Math.hypot(dx, dy);
      assert.ok((dx * me.vx + dy * me.vy) / (distance * Math.hypot(me.vx, me.vy)) > 0.999, `seed ${seed}`);
      racks.push(distance);
    }
  }
  assert.ok(racks.length > 12);
  assert.ok(Math.min(...racks) >= 99 && Math.max(...racks) <= 171);
  assert.ok(new Set(racks.map(Math.round)).size > 5, '远近随机');

  const facingWall = scenario('cue:0', ([me]) => {
    Object.assign(me, { x: 540, y: 110, vx: 60, vy: 0 });
    me.roleState.age = 449;
  });
  const early = facingWall.step(10);
  assert.ok(!actions(early, 'cue_shot').includes('rack'));
  assert.ok(actions(facingWall.step(200), 'cue_shot').includes('rack'), '反弹回来后补摆');
});

test('涂鸦师：敌人踩颜料减速并留下脚印，自己踩上去加速', () => {
  const engine = scenario('paint:1');
  const result = engine.step(100);
  const [me, foe] = result.snapshot.balls;
  assert.ok(foe.status.slowTicks > 0);
  assert.equal(me.status.slowTicks, 0);
  const later = engine.step(100);
  assert.ok(stateOf(later).splats.length > 2, '走出颜料后有脚印');
  const dry = scenario('paint:1', ([ball]) => { ball.roleState.splats = []; }).step(100);
  assert.ok(me.x > dry.snapshot.balls[0].x, '踩着颜料跑得更远');
});

test('涂鸦师：风干只伤站在颜料上的敌人，之后颜料清空', () => {
  const caught = scenario('paint:2').step(90);
  assert.deepEqual(damages(caught, 'paint_dry').map((e) => e.amount), [22]);
  assert.equal(stateOf(caught).splats.length, 0);
  const safe = scenario('paint:2', ([, foe]) => { foe.x = 560; }).step(90);
  assert.equal(damages(safe, 'paint_dry').length, 0);
});

test('厨师：三样相同必出大餐，同一道菜最多命中同一敌人 3 次', () => {
  const result = scenario('chef:1').step(230);
  assert.ok(actions(result, 'chef_cook').includes('feast'));
  const hits = damages(result, 'chef_flame');
  assert.ok(hits.length >= 1 && hits.length <= 3, `${hits.length} hits`);
  assert.ok(hits.every((e) => e.amount === 7));
});

test('厨师：黑暗料理四种结果都会出现，炸锅伤敌也伤自己', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 30; seed++) {
    const engine = scenario('chef:1', ([me]) => { me.roleState.pot = ['fish', 'chili', 'fish']; }, seed);
    seen.add(actions(engine.step(50), 'chef_cook')[0]);
  }
  assert.deepEqual([...seen].sort(), ['boom', 'heal', 'shield', 'spray']);
  const boom = damages(scenario('chef:2').step(60), 'chef_boom');
  assert.deepEqual(boom.map((e) => e.amount), [20, 3]);
});

test('鼓手：打中加快节奏，打空从头再来，同一拍不重复伤人', () => {
  const hit = scenario('drum:1').step(70);
  assert.deepEqual(damages(hit, 'drum_wave').map((e) => e.amount), [7]);
  assert.equal(stateOf(hit).combo, 5);
  const missed = scenario('drum:2').step(70);
  assert.equal(damages(missed, 'drum_wave').length, 0);
  assert.equal(stateOf(missed).combo, 0);
});

test('鼓手：每打空一拍运气加两成半，满了封顶，打中后重置', () => {
  const luckAfter = (id, luck) => stateOf(scenario(id, ([me]) => { me.roleState.luck = luck; }).step(70)).luck;
  assert.equal(luckAfter('drum:2', 0), 0.25);
  assert.equal(luckAfter('drum:2', 1), 1);
  assert.equal(luckAfter('drum:1', 0.75), 0);
});

test('鼓手：运气满时有一圈落在敌人附近，但位置随机、不保证打中', () => {
  const offsets = [];
  let missed = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const engine = duel('drum', seed);
    const saved = engine.exportState();
    Object.assign(saved.balls[0].roleState, { luck: 1, age: 9999 });
    engine.importState(saved);
    const struck = engine.step(1);
    const [, foe] = struck.snapshot.balls;
    const [{ waves }] = stateOf(struck).beats;
    offsets.push(Math.min(...waves.map((wave) => Math.hypot(wave.x - foe.x, wave.y - foe.y))));
    if (!damages(engine.step(61), 'drum_wave').length) missed += 1;
  }
  // 敌人贴着边框时，附近的落点可能在场外而改为完全随机，所以不要求每次都近。
  assert.ok(offsets.filter((offset) => offset <= 115).length >= 30);
  assert.ok(new Set(offsets.map(Math.round)).size > 20);
  assert.ok(missed > 0, '仍然可以躲开');
});

test('五个新角色：虚化中的敌人碰不到任何技能', () => {
  const cases = { 'snake:1': 'snake_body', 'cue:2': 'cue_ball', 'paint:2': 'paint_dry', 'chef:1': 'chef_flame', 'drum:1': 'drum_wave' };
  for (const [id, kind] of Object.entries(cases)) {
    const result = scenario(id, ([, foe]) => { foe.phaseUntil = 9999; }).step(120);
    assert.equal(damages(result, kind).length, 0, id);
  }
});

test('五个新角色：同种子完全复现，不同种子走向不同', () => {
  for (const roleKey of NEW_ROLES) {
    const first = duel(roleKey, 11).step(1200);
    assert.deepEqual(duel(roleKey, 11).step(1200), first, roleKey);
    assert.notDeepEqual(duel(roleKey, 12).step(1200).snapshot.balls, first.snapshot.balls, roleKey);
  }
});

test('五个新角色：非矩形地图上弹体与落点都不出界', () => {
  for (const mapKey of ['circle', 'hexagon', 'diamond', 'triangle']) {
    for (const roleKey of NEW_ROLES) {
      const engine = duel(roleKey, 3, { mapKey });
      const { width, height } = engine.snapshot();
      const edges = edgesOf(resolveArena({ mapKey, width, height }).outline);
      for (let i = 0; i < 20; i++) {
        const result = engine.step(60);
        const rs = stateOf(result);
        for (const list of [rs.shots, rs.globs, rs.flames, rs.foods, rs.splats]) {
          for (const item of list ?? []) {
            assert.ok(isInside(edges, item.x, item.y), `${mapKey} ${roleKey}`);
          }
        }
      }
    }
  }
});
