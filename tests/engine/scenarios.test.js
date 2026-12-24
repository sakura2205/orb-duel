// 演示场景专项（阶段 2.1 第 ④ 层之一）：97 场景经 createScenarioEngine 全量跑通。
// 契约断言：listScenarios/getScenario 字段白名单与错误行为、每场景预览场地 /
// running 直启 / durationSec 全程推进无异常、快照可序列化、事件合法、
// 实体与伤害按场景语义发生（迁移基线 expansion.test.js 的 demo 类断言）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { listScenarios, getScenario } from '../../src/engine/scenarios/index.js';
import { SCENARIOS } from '../../src/engine/scenarios/presets.js';
import { ROLE_CATALOG } from '../../src/config/catalog.js';
import { assertSerializableSnapshot } from '../../src/protocol/snapshot.js';
import { assertValidEvent, EVENT_TYPES } from '../../src/protocol/events.js';

const KNOWN_EVENT_TYPES = Object.values(EVENT_TYPES);

function checkEvents(events, label) {
  for (const event of events) {
    assert.ok(KNOWN_EVENT_TYPES.includes(event.type), `${label}: unknown event type ${event.type}`);
    assert.doesNotThrow(() => assertValidEvent(event), `${label}: invalid event ${event.type}`);
  }
}

test('listScenarios：37 角色全覆盖、字段白名单、共 135 场景', () => {
  let total = 0;
  for (const meta of ROLE_CATALOG) {
    const list = listScenarios(meta.key);
    assert.ok(list.length >= 1, `角色 ${meta.key} 至少一个场景`);
    for (const scenario of list) {
      assert.deepEqual(Object.keys(scenario).sort(), ['durationSec', 'id', 'index', 'label', 'roleKey', 'tip']);
      assert.equal(scenario.roleKey, meta.key);
      assert.equal(scenario.id, `${meta.key}:${scenario.index}`);
    }
    // index 连续（0 起）
    list.forEach((scenario, i) => assert.equal(scenario.index, i));
    total += list.length;
  }
  assert.equal(total, 135);
  assert.equal(SCENARIOS.length, 135);
  assert.throws(() => listScenarios('nope'), TypeError);
});

test('getScenario：按 id 取定义、未知 id 抛 TypeError', () => {
  const scenario = getScenario('sword:0');
  assert.equal(scenario.roleKey, 'sword');
  assert.equal(scenario.label, '小刀');
  assert.equal(getScenario('mirror:3').roleKey, 'mirror');
  assert.throws(() => getScenario('sword:99'), TypeError);
  assert.throws(() => getScenario('bogus'), TypeError);
});

test('97 场景全量：createScenarioEngine 直启 running、全程推进、快照与事件合法', () => {
  for (const def of SCENARIOS) {
    const label = `${def.id}（${def.label}）`;
    const engine = MatchEngine.createScenarioEngine(def.id, { seed: 20260301 });
    const snap = engine.snapshot();
    assert.equal(snap.mode, 'running', `${label}: 场景引擎直接 running`);
    assert.deepEqual(
      { width: snap.width, height: snap.height },
      { width: 600, height: 220 },
      `${label}: 预览场地 600×220`,
    );
    assert.equal(snap.balls.length, 1 + def.opponents.length, `${label}: 座位数`);
    for (const target of snap.balls.slice(1)) {
      assert.equal(target.roleKey, 'dummy', label);
      assert.deepEqual(target.roleState, {}, label);
      assert.deepEqual(target.telemetry, { kind: 'dummy' }, label);
    }
    assert.equal(snap.balls[0].roleKey, def.roleKey, `${label}: 主角角色`);
    assert.doesNotThrow(() => assertSerializableSnapshot(snap), `${label}: 初始快照可序列化`);
    // 全程推进（durationSec × 120 tick + 20 余量）；终局提前停
    const totalTicks = Math.ceil(def.durationSec * 120) + 20;
    const events = [];
    let remaining = totalTicks;
    while (remaining > 0) {
      const batch = Math.min(120, remaining);
      const result = engine.step(batch);
      events.push(...result.events);
      remaining -= batch;
      if (engine.snapshot().mode !== 'running') break;
    }
    const finalSnap = engine.snapshot();
    assert.doesNotThrow(() => assertSerializableSnapshot(finalSnap), `${label}: 终局快照可序列化`);
    checkEvents(events, label);
    // 主角在场景全程保持可序列化角色状态（roleState 是纯数据）
    assert.equal(typeof finalSnap.balls[0].roleState, 'object', `${label}: roleState 可序列化`);
  }
});

// demo 类语义断言（迁移基线 expansion.test.js 代表项）：固定 seed 下场景引擎
// 端到端复现原版演示阶段的核心机制结局——大奖护盾、退潮方向、断弦清理、
// 镜像召唤记忆、筑墙实体、瘟疫传染。
test('场景语义：大奖 37 盾、纵浪、断弦清链、镜像召唤、筑墙、瘟疫传染', () => {
  const runScenario = (id) => {
    const def = getScenario(id);
    const engine = MatchEngine.createScenarioEngine(id, { seed: 20260301 });
    const totalTicks = Math.ceil(def.durationSec * 120) + 20;
    const events = [];
    let remaining = totalTicks;
    while (remaining > 0) {
      const batch = Math.min(120, remaining);
      events.push(...engine.step(batch).events);
      remaining -= batch;
      if (engine.snapshot().mode !== 'running') break;
    }
    return { snap: engine.snapshot(), events };
  };

  // dice:7 大奖（基线：三连 3 点 = 大奖 15 + 双倍 22 → 37 盾，散射追击）
  {
    const { snap, events } = runScenario('dice:7');
    const dice = snap.balls[0];
    assert.equal(dice.roleKey, 'dice');
    assert.equal(dice.shield, 37, '三连 3 点大奖共获 37 盾（15+22）');
    assert.equal(dice.roleState.face, 3, '脚本注入骰面 3');
    assert.equal(events.filter((e) => e.type === 'dice_jackpot').length, 1, '大奖事件恰 1 条');
  }

  // 底墙向上发浪，第二个木桩在浪宽之外。
  {
    const { snap, events } = runScenario('tide:1');
    assert.equal(snap.balls[0].roleKey, 'tide');
    assert.equal(events.find((e) => e.type === 'tide_wave').direction, -2);
    assert.equal(snap.balls[2].hp, snap.balls[2].maxHp);
    assert.ok(events.some((e) => e.type === 'tide_wave'), '发射潮汐波');
  }

  // puppet:0 断弦（基线：两端拉开超限 → 断弦、links 清空、双方承伤）
  {
    const { snap, events } = runScenario('puppet:0');
    assert.ok(events.some((e) => e.type === 'puppet_link'), '先牵线');
    assert.ok(events.some((e) => e.type === 'puppet_snap'), '后断弦');
    assert.equal(snap.entities.links.length, 0, '断弦后牵线实体清空');
    const victim = snap.balls[1];
    assert.ok(victim.hp < victim.maxHp, '断弦对端承伤');
  }

  // mirror:3 镜像召唤（基线：镜像记录对手角色供 5 桶 mirrorTag 归类）
  {
    const { snap, events } = runScenario('mirror:3');
    assert.equal(snap.balls[0].roleKey, 'mirror');
    assert.ok(events.some((e) => e.type === 'mirror_summon'), '召唤镜像');
    assert.equal(snap.entities.mirrors.length, 1, '场上有 1 面镜像');
    assert.equal(snap.balls[0].roleState.memory.sourceRoleKey, 'dummy', '换位记录模拟伤害来源');
  }

  // builder:0 筑墙（基线：落成短墙实体，归属筑墙师）
  {
    const { snap, events } = runScenario('builder:0');
    assert.ok(events.some((e) => e.type === 'builder_wall_place'), '落成墙面');
    assert.equal(snap.entities.walls.length, 1, '场上 1 面墙');
    assert.equal(snap.entities.walls[0].ownerId, snap.balls[0].id, '墙归属筑墙师');
  }

  // plague:0 传染（基线：命中敌人挂瘟疫侵蚀，hits 按球 id 记账）
  {
    const { snap, events } = runScenario('plague:0');
    assert.ok(events.some((e) => e.type === 'plague_infect'), '瘟疫命中');
    const hits = snap.balls[0].roleState.hits;
    const victimId = String(snap.balls[1].id);
    assert.ok(hits[victimId] != null, 'hits 按对手球 id 记账');
  }
});

test('演示木桩不能加入正式对局，群战演示实际命中多个目标', () => {
  assert.throws(() => new MatchEngine({ seats: [{ roleKey: 'sword' }, { roleKey: 'dummy' }] }), /unknown roleKey/);
  const play = (id) => MatchEngine.createScenarioEngine(id).step(420);
  const hive = play('hive:0');
  assert.equal(hive.events.find((e) => e.type === 'hive_spawn').beeEids.length, 4);
  assert.equal(hive.snapshot.balls[0].shield, 3);
  assert.equal(play('split:0').events.find((e) => e.type === 'split_shoot').missileCount, 4);
  for (const [id, kind, amounts] of [
    ['tide:0', 'tide_wave', [9, 4]], ['ghost:0', 'ghost_phase', [6, 5]],
    ['wind:2', 'wind_gust', [9, 2]], ['wind:2', 'wind_slam', [9, 2]],
  ]) {
    const hits = MatchEngine.createScenarioEngine(id).step(id === 'wind:2' ? 336 : 420).events.filter((e) => e.type === 'damage' && e.kind === kind);
    assert.equal(new Set(hits.map((e) => e.targetId)).size, 2);
    assert.deepEqual(hits.map((e) => e.amount), amounts);
  }
});

test('场景续跑保留预设束缚，时印解控前木桩不吸血', () => {
  const engine = MatchEngine.createScenarioEngine('time:2');
  engine.step(100);
  const resumed = MatchEngine.createScenarioEngine('time:2');
  resumed.importState(JSON.parse(JSON.stringify(engine.exportState())));
  const held = resumed.step(120);
  assert.equal(held.snapshot.balls[0].status.grappledById, 2);
  const released = resumed.step(80);
  assert.equal(released.snapshot.balls[0].status.grappledById, null);
  assert.ok(released.events.some((e) => e.type === 'time_rewind'));
  assert.ok(![...held.events, ...released.events].some((e) => e.type.startsWith('vampire_')));
  assert.deepEqual(released.snapshot, engine.step(200).snapshot);
});
