import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchEngine } from '../../src/engine/MatchEngine.js';

function arrange(engine, fn) {
  const state = engine.exportState();
  fn(state.balls);
  engine.importState(state);
}

test('落雷、爱心、时间线、吸血骰和毒雾在出手时不必中，离开判定区后整轮落空', () => {
  for (const [id, start, duration, event] of [
    ['lightning:1', 23, 60, 'lightning_strike'],
    ['charm:0', 35, 305, 'charm_cast'],
    ['time:0', 19, 390, 'time_mark'],
    ['dice:4', 43, 245, 'dice_steal'],
    ['plague:0', 43, 430, 'plague_infect'],
  ]) {
    const make = () => MatchEngine.createScenarioEngine(id);
    const matches = e => e.type === event || e.kind === event;
    const engine = make();
    assert.ok(make().step(start + duration).events.some(matches), id);
    assert.ok(!engine.step(start).events.some(matches), id);
    arrange(engine, ([caster, target, extra]) => {
      Object.assign(caster, { vx: 0, vy: 0 });
      Object.assign(target, { x: 180, y: 30, vx: 0, vy: 0 });
      if (extra) Object.assign(extra, { x: 565, y: 180, vx: 0, vy: 0 });
    });
    assert.ok(!engine.step(duration).events.some(matches), id);
  }
});

test('丝线扫不到远端敌人时不建链，命中一人单向传伤、两人互传', () => {
  const far = MatchEngine.createScenarioEngine('puppet:2');
  arrange(far, ([a,b]) => { a.x = 32; b.x = 568; });
  assert.ok(!far.step(230).events.some(e => e.type === 'puppet_link'));
  for (const [id, count] of [['puppet:1', 2], ['puppet:2', 1]]) {
    const { events } = MatchEngine.createScenarioEngine(id).step(300);
    const link = events.find(e => e.type === 'puppet_link');
    assert.equal([link.aId, link.bId].filter(id => id !== link.ballId).length, count);
    assert.ok(events.some(e => e.type === 'puppet_transfer'));
  }
});

test('风圈以球心判定，边界外一像素不会受伤或击退，小场地同比缩小', () => {
  for (const width of [520, 1000]) {
    const engine = new MatchEngine({ width, height: 400, seed: 17,
      seats: ['wind','time','time'].map(roleKey => ({ roleKey })) });
    engine.dispatch({ type: 'start' });
    const radius = Math.min(300, Math.hypot(width, 400) * 0.42);
    arrange(engine, ([w,a,b]) => {
      w.roleState.cool = 719;
      for (const t of [w,a,b]) Object.assign(t, { x: 60, y: 50, vx: 0, vy: 0 });
      a.x += radius;
      b.y += radius + 1;
    });
    assert.equal(engine.step(1).snapshot.entities.gusts[0].maxRadius, radius);
    const { snapshot, events } = engine.step(48);
    assert.deepEqual(events.filter(e => e.type === 'damage' && e.kind === 'wind_gust').map(e => e.targetId), [2]);
    assert.equal(snapshot.entities.gusts.length, 0);
    assert.equal(snapshot.balls[2].vy, 0);
  }
});
