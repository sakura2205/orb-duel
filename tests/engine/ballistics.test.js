import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchEngine } from '../../src/engine/MatchEngine.js';

function match(key, count = 1, seed = 87) {
  const seats = [key, ...Array(count).fill('time')].map((roleKey) => ({ roleKey }));
  const engine = new MatchEngine({ seats, seed, width: 1000, height: 520 });
  engine.dispatch({ type: 'start' });
  set(engine, (balls) => balls.forEach((b, i) =>
    Object.assign(b, { x: i ? 700 : 100, y: 240, vx: 0, vy: 0 })));
  return engine;
}

function set(engine, fn) {
  const state = engine.exportState();
  fn(state.balls, state);
  engine.importState(state);
}

test('发射后移动目标，冰晶、工蜂、磁刃、金币、飞胞、灵火、琥珀反射弹和药瓶轨迹不变', () => {
  for (const [id, ticks, list, kind] of [
    ['frost:1', 40, 'shards', 'lance'], ['hive:0', 42, 'missiles', 'bee'],
    ['magnet:0', 48, 'missiles', 'disc'], ['dice:7', 102, 'shards', 'crown'],
    ['split:0', 42, 'shards', 'cell'], ['ghost:2', 110, 'shards', 'wisp'],
    ['amber:1', 175, 'shards', 'wisp'], ['brew:3', 40, 'missiles', 'bottle'],
  ]) {
    const make = () => MatchEngine.createScenarioEngine(id, { seed: 1 });
    const a = make();
    const b = make();
    a.step(ticks);
    b.step(ticks);
    const find = (s) => s.entities[list].filter((shot) => shot.kind === kind && shot.ownerId === 1
      && (kind !== 'cell' || shot.n === 7));
    assert.ok(find(a.snapshot()).length, id);
    set(b, (balls) => { balls[1].y = 34; balls[1].vy = 70; });
    const shots = find(a.step(10).snapshot);
    assert.ok(shots.length, id);
    assert.deepEqual(find(b.step(10).snapshot), shots, id);
  }
});

test('弹道受种子影响，发射后离开射线能躲过首轮，其他球可挡弹', () => {
  function launch(seed, blocker) {
    const engine = match('frost', blocker ? 2 : 1, seed);
    set(engine, ([mage, , other]) => {
      mage.roleState.charge = 514;
      if (other) other.y = 420;
    });
    engine.step();
    set(engine, ([, target, other]) => {
      target.vy = -210;
      if (other) Object.assign(other, { x: 330, y: 240 });
    });
    return engine;
  }
  const shot = (seed) => launch(seed).snapshot().entities.shards[0];
  assert.deepEqual(shot(38), shot(38));
  assert.notEqual(shot(38).vy, shot(39).vy);
  assert.equal(launch(38).step(115).snapshot.balls[1].status.chillStacks, 0);
  assert.equal(launch(38, true).step(115).snapshot.balls[2].status.chillStacks, 1);
});

test('潮汐师静止不发浪，四面墙各自向内发浪，触浪短暂加速，出界清除', () => {
  assert.equal(match('tide').step(550).snapshot.balls[0].roleState.waves.length, 0);
  for (const [x, y, vx, vy, dx, dy] of [
    [28, 110, -60, 0, 1, 0], [972, 110, 60, 0, -1, 0],
    [260, 28, 0, -60, 0, 1], [260, 492, 0, 60, 0, -1],
  ]) {
    const e = match('tide');
    set(e, ([caster]) => Object.assign(caster, { x, y, vx, vy }));
    const actor = e.step().snapshot.balls[0];
    const [wave] = actor.roleState.waves;
    assert.deepEqual([wave.dx, wave.dy, wave.width], [dx, dy, 190]);
    assert.deepEqual([wave.x, wave.y], [x - dx * 23.5, y - dy * 23.5]);
    assert.equal(actor.status.surfTicks, 60);
    set(e, ([caster]) => Object.assign(caster, { vx: 0, vy: 0 }));
    assert.equal(e.step(60).snapshot.balls[0].status.surfTicks, 0);
    assert.equal(e.step(170).snapshot.balls[0].roleState.waves.length, 0);
  }
});

test('角落双浪独立，场外侧目标不受伤，敌人不获得踏浪加速', () => {
  const e = match('tide', 2);
  set(e, ([caster, near, far]) => {
    Object.assign(caster, { x: 28, y: 28, vx: -120, vy: -120 });
    Object.assign(near, { x: 240, y: 85 });
    Object.assign(far, { x: 370, y: 255 });
  });
  assert.equal(e.step().snapshot.balls[0].roleState.waves.length, 2);
  const { snapshot, events } = e.step(100);
  assert.deepEqual(events.filter((ev) => ev.type === 'damage' && ev.kind === 'tide_wave')
    .map((ev) => ev.targetId), [2]);
  assert.equal(snapshot.balls[1].status.surfTicks, 0);
  assert.equal(snapshot.balls[2].hp, snapshot.balls[2].maxHp);
});

test('磁刃师去程每帧 12、回程每帧 14，割藤演示能清除两株预置荆棘', () => {
  const engine = MatchEngine.createScenarioEngine('magnet:1');
  const disc = snapshot => snapshot.entities.missiles.find(m => m.kind === 'disc');
  const first = engine.step(48).snapshot;
  assert.equal(first.entities.thorns.length, 2);
  let prev = disc(first);
  const seen = new Set();
  for (let i = 0; i < 70 && prev; i++) {
    const next = disc(engine.step(1).snapshot);
    if (!next) break;
    const distance = Math.hypot(next.x - prev.x, next.y - prev.y);
    assert.ok(Math.abs(distance - (prev.back ? 14 : 12)) < 1e-8);
    seen.add(prev.back);
    prev = next;
  }
  assert.deepEqual(seen, new Set([false, true]));
  assert.equal(engine.snapshot().entities.thorns.length, 0);
});

test('磁刃折返瞬间朝本体去向偏转，幅度随种子变化，之后保持直线', () => {
  const turn = (vy, seed) => {
    const e = match('magnet', 1, seed);
    set(e, ([caster]) => { caster.vy = vy; caster.roleState.flux = 780; });
    const disc = () => e.snapshot().entities.missiles.find((m) => m.kind === 'disc');
    e.step();
    while (!disc().back) e.step();
    const at = disc();
    const caster = e.snapshot().balls[0];
    const direct = Math.atan2(caster.y - at.y, caster.x - at.x);
    e.step(5);
    assert.equal(disc().angle, at.angle, '返程途中不得转向');
    // 朝左飞时，角度减小代表偏向下方。
    return Math.atan2(Math.sin(direct - at.angle), Math.cos(direct - at.angle));
  };
  assert.ok(Math.abs(turn(0, 1)) < 1e-9, '本体静止时直飞本体');
  assert.ok(turn(120, 1) > 0.01);
  assert.ok(turn(-120, 1) < -0.01);
  assert.notEqual(turn(120, 1), turn(120, 2));
});

test('磁刃回程命中和接住分别减冷却，叠加后出刃间隔为 4 秒', () => {
  const g = MatchEngine.createScenarioEngine('magnet:0');
  const { events, snapshot } = g.step(110);
  const launch = events.find(e => e.type === 'magnet_launch');
  assert.equal(events.filter(e => e.type === 'magnet_lock').length, 1);
  assert.equal(events.filter(e => e.type === 'magnet_catch').length, 1);
  assert.equal(snapshot.balls[0].roleState.flux, 110 - launch.tick + 120 + 180);
  const next = g.step(480).events.find(e => e.type === 'magnet_launch');
  assert.equal(next.tick - launch.tick, 480);

  const well = MatchEngine.createScenarioEngine('magnet:2').step(110);
  assert.ok(!well.events.some(e => e.type === 'magnet_lock'));
  assert.ok(well.events.some(e => e.type === 'magnet_catch'));
  assert.equal(well.snapshot.balls[0].roleState.flux, 110 - 48 + 180);
});

test('磁刃只在回程穿过两名新目标，各减一次，出界不获接刃奖励，充能封顶', () => {
  for (const initial of [0, 710]) {
    const g = match('magnet', 2);
    set(g, ([owner,a,b]) => {
      owner.roleState.flux = 779;
      b.x = 850;
    });
    g.step(1);
    set(g, ([owner,a,b], state) => {
      owner.roleState.flux = initial;
      owner.y = 380;
      a.x = 450;
      b.x = 300;
      Object.assign(state.entities.missiles[0], { x: 550, y: 240, angle: Math.PI, back: true });
    });
    const result = g.step(40);
    assert.equal(result.snapshot.entities.missiles.length, 0);
    const locks = result.events.filter(e => e.type === 'magnet_lock');
    assert.deepEqual(locks.map(e => e.targetId), [2, 3]);
    assert.ok(!result.events.some(e => e.type === 'magnet_catch'));
    assert.equal(result.snapshot.balls[0].roleState.flux, Math.min(780, initial + 40 + 240));
  }
});
