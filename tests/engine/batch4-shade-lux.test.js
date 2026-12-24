import test from 'node:test';
import assert from 'node:assert/strict';

import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { traceReflectedRay } from '../../src/engine/roles/lux.js';

function runTicks(engine, ticks) {
  const events = [];
  for (let i = 0; i < ticks; i++) {
    const res = engine.step(1);
    events.push(...res.events);
    if (res.snapshot.mode !== 'running') break;
  }
  return { snapshot: engine.snapshot(), events };
}

test('噬影者：踩中敌人影子隔空背刺 9 伤，敌人踩自身影子受 3 伤并拉长影子 4 秒且背刺 +2 伤（11 点）', () => {
  // 1. 撞中敌人影子隔空触发 9 点暗影背刺
  const backstabEngine = MatchEngine.createScenarioEngine('shade:0', { seed: 111 });
  const backstabRes = runTicks(backstabEngine, 80);
  assert.ok(backstabRes.events.some((e) => e.type === 'shade_shadow' && e.action === 'backstab'));
  assert.ok(backstabRes.events.some((e) => e.type === 'damage' && e.kind === 'shade_backstab' && e.amount === 9));

  // 2. 敌人踩中噬影者自身影子受 3 点伤害，且敌人影子被拉长 4 秒（480 tick）
  const stepEngine = MatchEngine.createScenarioEngine('shade:1', { seed: 112 });
  const stepRes = runTicks(stepEngine, 90);
  assert.ok(stepRes.events.some((e) => e.type === 'shade_shadow' && e.action === 'step'));
  assert.ok(stepRes.events.some((e) => e.type === 'damage' && e.kind === 'shade_step' && e.amount === 3));
  assert.equal(stepRes.snapshot.balls[0].telemetry.stretchedCount, 1, '敌人踩影后应进入 4 秒拉长暗影状态');

  // 3. 拉长暗影状态下被撞中影子：暗影背刺多造成 2 点伤害（9 + 2 = 11）
  const stretchedEngine = MatchEngine.createScenarioEngine('shade:2', { seed: 113 });
  const stretchedRes = runTicks(stretchedEngine, 80);
  assert.ok(stretchedRes.events.some((e) => e.type === 'shade_shadow' && e.action === 'backstab'));
  assert.ok(stretchedRes.events.some((e) => e.type === 'damage' && e.kind === 'shade_backstab' && e.amount === 11));
});

test('折光师：随机角度 4 次真实镜面反射（共 5 段），预警 0.45 秒后按反射次数递增结算伤害（7 → 10 → 13 → 16）', () => {
  // 1. 几何反射校验：4 次反射产出 5 段折线且端点首尾相接
  const segs = traceReflectedRay(120, 110, 0.7, 600, 220, 4);
  assert.equal(segs.length, 5);
  for (let i = 1; i < segs.length; i++) {
    assert.equal(segs[i].x1, segs[i - 1].x2);
    assert.equal(segs[i].y1, segs[i - 1].y2);
    assert.equal(segs[i].bounce, i);
  }

  // 2. 定时发射并预警 0.45 秒（54 tick）后引爆
  const castEngine = MatchEngine.createScenarioEngine('lux:0', { seed: 121 });
  const castRes = runTicks(castEngine, 100);
  assert.ok(castRes.events.some((e) => e.type === 'lux_laser' && e.action === 'warn'));
  assert.ok(castRes.events.some((e) => e.type === 'lux_laser' && e.action === 'fire'));

  // 3. 首段（0 次反射）命中造成 7 点伤害
  const seg0Engine = MatchEngine.createScenarioEngine('lux:1', { seed: 122 });
  const seg0Res = runTicks(seg0Engine, 45);
  assert.ok(seg0Res.events.some((e) => e.type === 'damage' && e.kind === 'lux_laser' && e.amount === 7));

  // 4. 高反射段（>=3 次反射）命中造成 16 点伤害
  const seg3Engine = MatchEngine.createScenarioEngine('lux:2', { seed: 123 });
  const seg3Res = runTicks(seg3Engine, 45);
  assert.ok(seg3Res.events.some((e) => e.type === 'damage' && e.kind === 'lux_laser' && e.amount === 16));
});

test('噬影者与折光师混战：同种子确定性一致且支持 JSON 存档往返续跑', () => {
  const opts = {
    width: 900,
    height: 540,
    seed: 20261227,
    seats: [
      { roleKey: 'shade' },
      { roleKey: 'lux' },
      { roleKey: 'referee' },
      { roleKey: 'angler' },
    ],
  };
  const a = new MatchEngine(opts);
  const b = new MatchEngine(opts);
  a.dispatch({ type: 'start' });
  b.dispatch({ type: 'start' });

  a.step(300);
  b.step(300);
  a.importState(JSON.parse(JSON.stringify(a.exportState())));

  a.step(600);
  b.step(600);
  assert.deepEqual(a.snapshot(), b.snapshot());
});
