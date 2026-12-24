import test from 'node:test';
import assert from 'node:assert/strict';

import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { threadVertex } from '../../src/engine/roles/stitch.js';

function runTicks(engine, ticks) {
  const events = [];
  for (let i = 0; i < ticks; i++) {
    const res = engine.step(1);
    events.push(...res.events);
    if (res.snapshot.mode !== 'running') break;
  }
  return { snapshot: engine.snapshot(), events };
}

test('缝魂师：每 3 秒射针钉墙，相邻针连线伤害，移动改变丝线角度扫切敌人', () => {
  // 1. 掷针钉墙
  const shootEngine = MatchEngine.createScenarioEngine('stitch:0', { seed: 11 });
  const shootRes = runTicks(shootEngine, 120);
  const stitch = shootRes.snapshot.balls[0];
  assert.ok(shootRes.events.some((e) => e.type === 'stitch_needle' && e.action === 'shoot'));
  assert.ok(shootRes.events.some((e) => e.type === 'stitch_needle' && e.action === 'pin'));
  assert.equal(stitch.telemetry.pins, 1);

  // 2. 丝线切割敌人（9 点伤害）
  const cutEngine = MatchEngine.createScenarioEngine('stitch:1', { seed: 12 });
  const cutRes = runTicks(cutEngine, 240);
  assert.ok(cutRes.events.some((e) => e.type === 'stitch_needle' && e.action === 'cut'));
  assert.ok(cutRes.events.some((e) => e.type === 'damage' && e.kind === 'stitch_thread' && e.amount === 9));

  // 3. 移动改变丝线角度（纯几何校验 + 实战扫切）
  const v1 = threadVertex({ x: 100, y: 110 }, { x: 300, y: 4 }, { x: 300, y: 216 }, 600, 220);
  const v2 = threadVertex({ x: 450, y: 110 }, { x: 300, y: 4 }, { x: 300, y: 216 }, 600, 220);
  assert.notEqual(v1.x, v2.x);
  const sweepEngine = MatchEngine.createScenarioEngine('stitch:2', { seed: 13 });
  const sweepRes = runTicks(sweepEngine, 240);
  assert.ok(sweepRes.events.some((e) => e.type === 'damage' && e.kind === 'stitch_thread'));
});

test('角斗士：抓取旋转两圈切线甩出，撞墙追加 12 伤，砸中其他球双方同时受 10 伤', () => {
  // 1. 抓取 → 旋转 → 甩出 + 撞墙重击
  const slamEngine = MatchEngine.createScenarioEngine('gladiator:2', { seed: 21 });
  const slamRes = runTicks(slamEngine, 260);
  assert.ok(slamRes.events.some((e) => e.type === 'gladiator_throw' && e.action === 'grab'));
  assert.ok(slamRes.events.some((e) => e.type === 'gladiator_throw' && e.action === 'throw'));
  assert.ok(slamRes.events.some((e) => e.type === 'damage' && e.kind === 'gladiator_throw' && e.amount === 6));
  assert.ok(slamRes.events.some((e) => e.type === 'gladiator_throw' && e.action === 'slam'));
  assert.ok(slamRes.events.some((e) => e.type === 'damage' && e.kind === 'gladiator_slam' && e.amount === 12));

  // 2. 砸中其他小球：双方同时受 10 点伤害
  const crashEngine = MatchEngine.createScenarioEngine('gladiator:3', { seed: 22 });
  const crashRes = runTicks(crashEngine, 120);
  assert.ok(crashRes.events.some((e) => e.type === 'gladiator_throw' && e.action === 'crash'));
  const crashDamages = crashRes.events.filter((e) => e.type === 'damage' && e.kind === 'gladiator_crash');
  assert.equal(crashDamages.length, 2);
  assert.deepEqual(
    crashDamages.map((e) => e.targetId).sort((a, b) => a - b),
    [2, 3],
  );
  assert.ok(crashDamages.every((e) => e.amount === 10));
});

test('寄生体：接触植入、窃取治疗与护盾、宿主施法催熟、破体 16 伤并生成幼虫感染新宿主', () => {
  // 1. 接触植入
  const implantEngine = MatchEngine.createScenarioEngine('parasite:0', { seed: 31 });
  const implantRes = runTicks(implantEngine, 120);
  assert.ok(implantRes.events.some((e) => e.type === 'parasite_infest' && e.action === 'implant'));
  assert.equal(implantRes.snapshot.balls[0].telemetry.hosts, 1);

  // 2. 窃取宿主治疗与护盾
  const siphonEngine = MatchEngine.createScenarioEngine('parasite:1', { seed: 32 });
  const siphonRes = runTicks(siphonEngine, 150);
  assert.ok(siphonRes.events.some((e) => e.type === 'heal' && e.sourceKind === 'parasite_siphon' && e.ballId === 1));
  assert.ok(siphonRes.snapshot.balls[0].hp > 65);
  assert.ok(siphonRes.snapshot.balls[0].shield >= 4);
  assert.ok(siphonRes.snapshot.balls[1].shield <= 4);

  // 3. 破体而出造成 16 伤并孵化幼虫
  const burstEngine = MatchEngine.createScenarioEngine('parasite:2', { seed: 33 });
  const burstRes = runTicks(burstEngine, 100);
  assert.ok(burstRes.events.some((e) => e.type === 'parasite_infest' && e.action === 'burst'));
  assert.ok(burstRes.events.some((e) => e.type === 'damage' && e.kind === 'parasite_burst' && e.amount === 16));
  assert.ok(burstRes.snapshot.balls[0].telemetry.larvae >= 1);

  // 4. 幼虫追击新宿主并二次寄生
  const spreadEngine = MatchEngine.createScenarioEngine('parasite:3', { seed: 34 });
  const spreadRes = runTicks(spreadEngine, 240);
  assert.ok(spreadRes.events.some((e) => e.type === 'parasite_infest' && e.action === 'larva'));
  assert.ok(spreadRes.events.some((e) => e.type === 'damage' && e.kind === 'parasite_larva' && e.amount === 4));
  assert.equal(spreadRes.snapshot.balls[0].telemetry.hosts, 1);
});

test('折纸师：折痕预警 1 秒镜像翻转敌人与飞行道具、叠压 14 伤、三折同时撕裂', () => {
  // 1. 镜像翻转飞行道具
  const projEngine = MatchEngine.createScenarioEngine('origami:1', { seed: 41 });
  const beforeShardX = projEngine.snapshot().entities.shards[0].x;
  const projRes = runTicks(projEngine, 80);
  assert.ok(projRes.events.some((e) => e.type === 'origami_fold' && e.action === 'fold'));
  const afterShard = projRes.snapshot.entities.shards[0];
  assert.ok(beforeShardX > 300);
  assert.ok(afterShard && afterShard.x < 300, '飞行道具应沿折痕镜像翻转到另一侧');

  // 2. 敌人折叠到一起受 14 点挤压伤害
  const crushEngine = MatchEngine.createScenarioEngine('origami:2', { seed: 42 });
  const crushRes = runTicks(crushEngine, 100);
  const crushDamages = crushRes.events.filter((e) => e.type === 'damage' && e.kind === 'origami_crush');
  assert.equal(crushDamages.length, 2);
  assert.ok(crushDamages.every((e) => e.amount === 14));

  // 3. 连续折叠三次后展开纸张，所有折痕同时撕裂
  const tearEngine = MatchEngine.createScenarioEngine('origami:3', { seed: 43 });
  const tearRes = runTicks(tearEngine, 180);
  assert.ok(tearRes.events.some((e) => e.type === 'origami_fold' && e.action === 'tear'));
  assert.ok(tearRes.events.some((e) => e.type === 'damage' && e.kind === 'origami_tear' && e.amount === 12));
  assert.equal(tearRes.snapshot.balls[0].telemetry.folds, 0);
});

test('四名新角色 4 球混战：同种子确定性一致且支持 JSON 存档往返续跑', () => {
  const opts = {
    width: 900,
    height: 540,
    seed: 20261224,
    seats: [
      { roleKey: 'stitch' },
      { roleKey: 'gladiator' },
      { roleKey: 'parasite' },
      { roleKey: 'origami' },
    ],
  };
  const a = new MatchEngine(opts);
  const b = new MatchEngine(opts);
  a.dispatch({ type: 'start' });
  b.dispatch({ type: 'start' });

  a.step(300);
  b.step(300);
  const saved = JSON.parse(JSON.stringify(a.exportState()));
  a.importState(saved);

  a.step(600);
  b.step(600);
  assert.deepEqual(a.snapshot(), b.snapshot());
});
