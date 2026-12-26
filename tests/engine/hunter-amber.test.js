import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchEngine } from '../../src/engine/MatchEngine.js';

const demo = (id) => MatchEngine.createScenarioEngine(id);
const hits = (events, kind) => events.filter((e) => e.type === 'damage' && e.kind === kind);

test('猎手潜水穿过近处木桩，选择生命比例最低的远处目标', () => {
  const engine = demo('hunter:0');
  const diving = engine.step(250);
  assert.equal(diving.snapshot.balls[0].roleState.targetId, 3);
  assert.ok(diving.snapshot.balls[0].x > 237);
  assert.equal(hits(diving.events, 'contact').length, 0);
  const surfaced = engine.step(50);
  assert.equal(hits(surfaced.events, 'hunter_bite')[0].targetId, 3);
  assert.equal(surfaced.snapshot.balls[0].telemetry.diveTicks, 0);
});

test('猎手潜水全程无敌，跃出后恢复受伤', () => {
  // 磁刃命中不检查相位，用它确认免伤来自无敌本身。
  const bladeHits = (diveAge) => {
    const engine = new MatchEngine({ seed: 3, seats: [{ roleKey: 'hunter' }, { roleKey: 'magnet' }] });
    engine.dispatch({ type: 'start' });
    const saved = engine.exportState();
    Object.assign(saved.balls[0], { x: 300, y: 250, vx: 0, vy: 0 });
    Object.assign(saved.balls[1], { x: 400, y: 250, vx: 0, vy: 0 });
    saved.balls[0].roleState.age = diveAge;
    saved.balls[1].roleState.flux = 780;
    engine.importState(saved);
    const { events, snapshot } = engine.step(20);
    assert.ok(events.some((e) => e.type === 'skill_hit' && e.targetId === 1), '磁刃应命中猎手');
    assert.equal(snapshot.balls[0].status.invulnerableTicks, snapshot.balls[0].telemetry.diveTicks);
    return hits(events, 'magnet_outbound').length;
  };
  assert.equal(bladeHits(959), 0, '潜水中不受伤');
  assert.equal(bladeHits(0), 1, '水面上正常受伤');

  const engine = demo('hunter:2');
  while (engine.step(1).snapshot.balls[0].telemetry.diveTicks === 0);
  const surfaced = engine.step(240).snapshot.balls[0];
  assert.equal(surfaced.telemetry.diveTicks, 0);
  assert.equal(surfaced.status.invulnerableTicks, 0, '跃出后无敌结束');
});

test('猎手三段流血，严格低于四分之一时伤害翻倍，击杀刷新', () => {
  const normal = demo('hunter:2').step(702);
  assert.deepEqual(hits(normal.events, 'hunter_bleed').map((e) => e.amount), [3, 3, 3]);
  for (const [hp, expected] of [[25, 7], [24, 14]]) {
    const engine = demo('hunter:3');
    const saved = engine.exportState();
    saved.balls[1].hp = hp;
    engine.importState(saved);
    assert.equal(hits(engine.step(270).events, 'hunter_bite')[0].amount, expected);
  }
  const feast = demo('hunter:3').step(271);
  assert.equal(feast.snapshot.balls[1].alive, false);
  assert.equal(feast.snapshot.balls[0].roleState.targetId, 3);
  assert.equal(feast.events.filter((e) => e.action === 'dive').length, 2);
});

test('琥珀捕获后移除原弹体，存档恢复后以新主人身份结算伤害', () => {
  for (const kind of ['wisp', 'cell', 'glass', 'die', 'crown', 'lance', 'bee', 'disc', 'bottle']) {
    const engine = demo('amber:1');
    const saved = engine.exportState();
    const shot = saved.entities.shards.pop();
    const missiles = ['bee', 'disc', 'bottle'].includes(kind);
    saved.entities[missiles ? 'missiles' : 'shards'].push({ ...shot, kind, x: 299, targetId: 1 });
    engine.importState(saved);
    const stored = engine.step(1).snapshot;
    assert.equal(stored.entities.shards.length + stored.entities.missiles.length, 0, kind);
    assert.equal(stored.balls[0].roleState.crystals[0].item.kind, kind);
    const copy = demo('amber:1');
    copy.drainEvents();
    copy.importState(JSON.parse(JSON.stringify(engine.exportState())));
    const result = engine.step(420);
    assert.deepEqual(copy.step(420), result);
    assert.equal(result.events.filter((e) => e.action === 'break').length, 1);
    if (kind === 'lance') {
      assert.ok(result.events.some((e) => e.type === 'frost_chill' && e.ballId === 1));
    } else {
      const damage = result.events.filter((e) => e.type === 'damage' && e.kind !== 'contact');
      assert.equal(damage.length, kind === 'disc' ? 2 : 1, kind);
      assert.ok(damage.every((e) => e.sourceId === 1 && e.targetId === 2), kind);
    }
  }
});

test('琥珀演示重播与并行实例互不消耗预设结晶', () => {
  for (const id of ['amber:1', 'amber:2', 'amber:3']) {
    const first = demo(id);
    const parallel = demo(id);
    const expected = first.step(430);
    assert.ok(expected.events.some((e) => e.action === 'break'));
    assert.deepEqual(parallel.step(430), expected);
    assert.deepEqual(demo(id).step(430), expected);
  }
});

test('活体标本封存 144 tick，三晶共鸣每隔 36 tick 破裂一次', () => {
  const { events } = demo('amber:2').step(420);
  const seal = events.find((e) => e.action === 'seal');
  const hit = hits(events, 'amber_shatter')[0];
  assert.equal(hit.tick - seal.tick, 144);
  assert.equal(hit.amount, 8);
  const chain = demo('amber:3').step(450);
  const start = chain.events.find((e) => e.action === 'resonate').tick;
  assert.deepEqual(chain.events.filter((e) => e.action === 'break').map((e) => e.tick - start), [36, 72, 108]);
  assert.equal(chain.snapshot.balls[0].maxHp, 155);
  assert.equal(hits(chain.events, 'amber_shot')[0].amount, 8);
  assert.equal(chain.snapshot.balls[0].telemetry.crystals, 0);
  for (const kind of ['magnet_outbound', 'magnet_return', 'hive_sting', 'amber_shot']) {
    assert.equal(hits(chain.events, kind).length, 1);
  }
});

test('琥珀随机飘浮：方向由种子决定，不追敌人也不飘回收藏家，始终留在场内', () => {
  const headings = new Set();
  let nearer = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const engine = new MatchEngine({ width: 1000, height: 520, seats: [{ roleKey: 'amber' }, { roleKey: 'time' }], seed });
    engine.dispatch({ type: 'start' });
    const saved = engine.exportState();
    const [ball, foe] = saved.balls;
    Object.assign(ball, { x: 60, y: 60, vx: 0, vy: 0, stasisUntil: 99999 });
    Object.assign(foe, { x: 940, y: 460, vx: 0, vy: 0, stasisUntil: 99999 });
    ball.roleState.age = 599;
    engine.importState(saved);
    const crystal = () => structuredClone(engine.snapshot().balls[0].roleState.crystals[0]);
    engine.step(1);
    const from = crystal();
    engine.step(180);
    const to = crystal();
    if (!to) continue;
    headings.add(Math.round(Math.atan2(to.y - from.y, to.x - from.x)));
    if (Math.hypot(940 - to.x, 460 - to.y) < Math.hypot(940 - from.x, 460 - from.y)) nearer += 1;
    assert.ok(to.x >= 24 && to.y >= 24 && to.x <= 976 && to.y <= 496);
  }
  assert.ok(headings.size >= 4, '各个方向都有');
  assert.ok(nearer < 40);
});
