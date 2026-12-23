// 扩展 12 角色行为迁移（阶段 2.2 第 ③ 步之一）：legacy tests/expansion.test.js
// 与 tests/battle.test.js 中尚未被 tests/engine/** 覆盖的断言，全部改写为对
// MatchEngine.createScenarioEngine 场景载体的等价断言后固化于此。
// 每条断言的期望值均由固定 seed 的确定性引擎实测复核（场景定义见 presets.js）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { getScenario } from '../../src/engine/scenarios/index.js';

const BASE_SEED = 20260301;

/** 固定 seed 下把场景推进到契约时长，收集事件与实体峰值。 */
function runScenario(id, seed = BASE_SEED) {
  const def = getScenario(id);
  const engine = MatchEngine.createScenarioEngine(id, { seed });
  const total = Math.ceil(def.durationSec * 120) + 20;
  const events = [];
  const entityPeak = new Map();
  let remaining = total;
  let snapshot = engine.snapshot();
  while (remaining > 0) {
    const batch = Math.min(30, remaining);
    const result = engine.step(batch);
    remaining -= batch;
    events.push(...result.events);
    for (const [kind, records] of Object.entries(result.snapshot.entities)) {
      entityPeak.set(kind, Math.max(entityPeak.get(kind) ?? 0, records.length));
    }
    snapshot = result.snapshot;
    if (snapshot.mode !== 'running') break;
  }
  return { snapshot, events, entityPeak };
}

const countType = (events, type) => events.filter((event) => event.type === type).length;

test('brew 投药：飞行弹体、落地药水与 4 点溅射（基线 expansion 投药落点断言）', () => {
  const { snapshot, events, entityPeak } = runScenario('brew:3');
  assert.ok(events.some((e) => e.type === 'brew_throw'), '投掷事件发生');
  assert.ok((entityPeak.get('missiles') ?? 0) >= 1, '弹体飞行实体出现');
  assert.ok((entityPeak.get('potions') ?? 0) >= 1, '落地药水留场');
  const victim = snapshot.balls[1];
  assert.equal(victim.maxHp - victim.hp, 4, '落地溅射恰好 4 点');
});

test('brew 爆燃：预置弹体落地成药水、投掷循环推进（基线 expansion 爆燃断言）', () => {
  const { snapshot, events, entityPeak } = runScenario('brew:0');
  assert.ok(events.some((e) => e.type === 'brew_throw'), '投掷事件发生');
  assert.equal(entityPeak.get('missiles'), 1, '只有新投瓶在飞');
  assert.equal(entityPeak.get('potions'), 1, '预置红药池在场');
  assert.equal(snapshot.entities.potions.length, 0, '混色消耗药池');
  assert.equal(events.find((e) => e.type === 'brew_mix')?.mixKind, 'detonate');
  const brew = snapshot.balls[0];
  assert.ok(brew.roleState.phase >= 2, '投药循环 phase 推进');
});

test('brew 吸附混合：异色药剂 mix（静止木桩连续两轮投药）', () => {
  const engine = MatchEngine.createScenarioEngine('brew:3', { seed: 2 });
  const saved = engine.exportState();
  saved.balls[1].vx = 0;
  engine.importState(saved);
  const first = engine.step(120);
  const events = [...first.events, ...engine.step(300).events];
  assert.equal(countType(events, 'brew_throw'), 2);
  assert.equal(countType(events, 'brew_mix'), 1, '异色药剂吸附混合恰一次');
  assert.equal(first.snapshot.entities.potions.length, 1, '药剂实体出现');
});

test('ember 闭环：火径成环引爆圈内敌人恰 15 点（基线 battle 闭环伤害断言）', () => {
  const { snapshot, events, entityPeak } = runScenario('ember:1');
  assert.equal(countType(events, 'ember_loop_detonate'), 1, '闭环引爆恰一次');
  assert.ok((entityPeak.get('flames') ?? 0) >= 11, '预置 11 段火径在场');
  const victim = snapshot.balls[1];
  assert.equal(victim.maxHp - victim.hp, 15, '圈内目标受 15 点闭环伤害');
});

test('hive 蜂蜜：蜂蜇后死亡留蜜减速区（基线 expansion 蜂蜜减速断言）', () => {
  const { snapshot, events, entityPeak } = runScenario('hive:1');
  assert.equal(countType(events, 'hive_sting'), 3, '三只蜂各蜇一次');
  assert.equal(countType(events, 'deployable_destroyed'), 0, '正常蜂蜇不会触发撞散');
  assert.equal(snapshot.entities.missiles.filter((m) => m.kind === 'bee').length, 0);
  assert.equal(entityPeak.get('honey'), 3, '三只蜂全部转化为蜂蜜');
  assert.ok(snapshot.entities.honey.every((h) => h.life >= 0 && Number.isFinite(h.x) && Number.isFinite(h.y)), '蜂蜜实体字段干净');
});

test('mirror 换位：受技能伤害与镜像换位并复刻对手（基线 expansion 换位断言）', () => {
  // 演示的脚本随机数保证受到模拟伤害时换位。
  const { snapshot, events, entityPeak } = runScenario('mirror:3', 2);
  const mirror = snapshot.balls[0];
  assert.ok(events.some((e) => e.type === 'mirror_summon'), '召唤镜像');
  assert.equal((entityPeak.get('mirrors') ?? 0), 1, '场上恰一面镜像');
  assert.equal(mirror.roleState.swapped, true, '换位已发生');
  assert.equal(countType(events, 'mirror_swap'), 1);
  assert.equal(countType(events, 'brew_mix'), 0);
  assert.equal(mirror.roleState.memory.sourceRoleKey, 'dummy', '记忆记录模拟伤害来源');
});

test('split 裂变：本体消耗生命分出两颗子球（基线 battle 裂变断言）', () => {
  const { snapshot, events, entityPeak } = runScenario('split:0');
  assert.equal(countType(events, 'split_divide'), 1, '裂变事件发生');
  assert.ok((entityPeak.get('subOrbs') ?? 0) >= 2, '分出两颗子球');
  const split = snapshot.balls[0];
  assert.ok(split.hp < 69, '裂变消耗本体生命');
  assert.ok(split.hp >= 40, '消耗量在语义保底范围内');
});

test('split 融合：子球返还能量、本体回复等于携带之和（基线 battle hp 守恒断言）', () => {
  const { snapshot, events } = runScenario('split:3');
  assert.equal(countType(events, 'split_merge'), 2, '两颗子球先后融合');
  assert.equal(countType(events, 'heal'), 2, '每次融合各触发一次治疗');
  const split = snapshot.balls[0];
  assert.equal(split.hp, 69, '本体 55 + 两颗子球各携 7 = 69（守恒返还）');
  assert.equal(snapshot.entities.subOrbs.length, 0, '融合后子球清空');
});

test('builder 碎墙：第三次碰撞爆破并清场，自身穿墙不受阻（基线 battle 碎墙与穿墙断言）', () => {
  const { snapshot, events, entityPeak } = runScenario('builder:1');
  assert.equal(countType(events, 'builder_wall_shatter'), 1, '墙体碎裂事件发生');
  assert.ok((entityPeak.get('walls') ?? 0) >= 1, '墙面在场');
  assert.equal(snapshot.entities.walls.length, 0, '碎裂后墙面清空');
  const victim = snapshot.balls[1];
  assert.ok(victim.maxHp - victim.hp >= 15, '敌人承受碰撞与爆破伤害');
  const builder = snapshot.balls[0];
  assert.ok(builder.x > 300, '筑墙师从墙左侧（x=112 起步）穿过墙位（x=300）抵达右侧');
});

test('builder 围城：第四面墙落成、四墙收拢爆破后全清（基线 battle 围城断言）', () => {
  const { snapshot, events, entityPeak } = runScenario('builder:2');
  assert.equal(countType(events, 'builder_wall_place'), 1, '第四面墙落成');
  assert.equal((entityPeak.get('walls') ?? 0), 4, '四面墙集齐');
  assert.equal(countType(events, 'builder_siege_detonate'), 1, '围城爆破触发');
  assert.equal(snapshot.entities.walls.length, 0, '爆破后四墙全清');
  const victim = snapshot.balls[1];
  assert.ok(victim.hp < 60, '围城伤害沉重（碰撞+收拢+爆破）');
});

test('ghost 虚化：相位穿人每轮一次并射出灵火（基线 expansion 穿墙虚化断言）', () => {
  const { snapshot, events } = runScenario('ghost:1');
  assert.equal(countType(events, 'ghost_phase'), 1, '虚化技能释放');
  assert.ok(events.some((e) => e.type === 'ghost_wisp'), '现形时射出灵火');
  const ghost = snapshot.balls[0];
  const victim = snapshot.balls[1];
  assert.equal(ghost.roleState.hits[String(victim.id)], true, '穿过敌人并按目标记账（每轮一次）');
  assert.ok(victim.maxHp - victim.hp >= 8, '穿越造成接触伤害');
});
