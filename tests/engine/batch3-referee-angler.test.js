import test from 'node:test';
import assert from 'node:assert/strict';

import { MatchEngine } from '../../src/engine/MatchEngine.js';

function runTicks(engine, ticks) {
  const events = [];
  for (let i = 0; i < ticks; i++) {
    const res = engine.step(1);
    events.push(...res.events);
    if (res.snapshot.mode !== 'running') break;
  }
  return { snapshot: engine.snapshot(), events };
}

test('裁判：每 6 秒吹哨随机禁令，违例吃黄牌，两张黄牌亮红牌扣 16 伤并罚入禁闭红框定身 1.5 秒', () => {
  // 1. 定时吹哨颁布随机禁令
  const decreeEngine = MatchEngine.createScenarioEngine('referee:0', { seed: 91 });
  const decreeRes = runTicks(decreeEngine, 50);
  assert.ok(decreeRes.events.some((e) => e.type === 'referee_whistle' && e.action === 'decree'));
  assert.ok(['no_wall', 'no_cast', 'no_touch'].includes(decreeRes.snapshot.balls[0].telemetry.rule));

  // 2. 违反禁止撞墙禁令吃 1 张黄牌（3 点轻伤）
  const yellowEngine = MatchEngine.createScenarioEngine('referee:1', { seed: 92 });
  const yellowRes = runTicks(yellowEngine, 80);
  assert.ok(yellowRes.events.some((e) => e.type === 'referee_whistle' && e.action === 'yellow'));
  assert.equal(yellowRes.snapshot.balls[0].telemetry.yellowCount, 1);
  assert.ok(yellowRes.events.some((e) => e.type === 'damage' && e.kind === 'referee_red' && e.amount === 3));

  // 3. 叠满 2 张黄牌立刻出示红牌：16 点重伤 + 1.5 秒定身
  const redEngine = MatchEngine.createScenarioEngine('referee:2', { seed: 93 });
  const redRes = runTicks(redEngine, 80);
  assert.ok(redRes.events.some((e) => e.type === 'referee_whistle' && e.action === 'red'));
  assert.ok(redRes.events.some((e) => e.type === 'damage' && e.kind === 'referee_red' && e.amount === 16));
  assert.ok(redRes.snapshot.balls[1].status.stasisTicks > 0, '红牌目标应进入禁闭定身状态');
});

test('垂钓者：随机抛竿漂浮 4.5 秒（540 tick）、咬钩猛拽 13 伤、空军随机钓起河豚/锦鲤/破靴子', () => {
  // 1. 抛竿落点随机且鱼钩漂浮正好 4.5 秒（540 tick）
  const castEngine = MatchEngine.createScenarioEngine('angler:0', { seed: 101 });
  const castRes = runTicks(castEngine, 40);
  assert.ok(castRes.events.some((e) => e.type === 'angler_hook' && e.action === 'cast'));
  assert.equal(castRes.snapshot.balls[0].telemetry.hookActive, true);
  assert.ok(castRes.snapshot.balls[0].telemetry.hookTicks > 520, '鱼钩应漂浮 4.5 秒（540 tick）');

  // 2. 敌人撞上浮漂咬钩：猛拽向垂钓者并受 13 点伤害
  const biteEngine = MatchEngine.createScenarioEngine('angler:1', { seed: 102 });
  const biteRes = runTicks(biteEngine, 100);
  assert.ok(biteRes.events.some((e) => e.type === 'angler_hook' && e.action === 'bite'));
  assert.ok(biteRes.events.some((e) => e.type === 'damage' && e.kind === 'angler_yank' && e.amount === 13));
  assert.equal(biteRes.snapshot.balls[0].telemetry.hookActive, false);

  // 3. 空军收竿钓起膨胀河豚：原地 14 点范围爆炸
  const pufferEngine = MatchEngine.createScenarioEngine('angler:2', { seed: 103 });
  const pufferRes = runTicks(pufferEngine, 50);
  assert.ok(pufferRes.events.some((e) => e.type === 'angler_hook' && e.action === 'puffer'));
  assert.ok(pufferRes.events.some((e) => e.type === 'damage' && e.kind === 'angler_puffer' && e.amount === 14));

  // 4. 空军收竿钓起破靴子：弹墙飞出砸伤敌人 11 点
  const bootEngine = MatchEngine.createScenarioEngine('angler:3', { seed: 104 });
  const bootRes = runTicks(bootEngine, 120);
  assert.ok(bootRes.events.some((e) => e.type === 'angler_hook' && e.action === 'boot'));
  assert.ok(bootRes.events.some((e) => e.type === 'damage' && e.kind === 'angler_boot' && e.amount === 11));
});

test('裁判与垂钓者混战：同种子确定性一致且支持 JSON 存档往返续跑', () => {
  const opts = {
    width: 900,
    height: 540,
    seed: 20261226,
    seats: [
      { roleKey: 'referee' },
      { roleKey: 'angler' },
      { roleKey: 'mimic' },
      { roleKey: 'sword' },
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
