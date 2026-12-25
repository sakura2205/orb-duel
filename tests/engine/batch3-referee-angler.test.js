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

test('裁判：吹哨随机禁令，违例吃黄牌，两张黄牌亮红牌扣 16 伤并罚入禁闭红框定身 1.5 秒', () => {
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

  // 3. 叠满 2 张黄牌立刻出示红牌：16 点伤害 + 1.5 秒定身
  const redEngine = MatchEngine.createScenarioEngine('referee:2', { seed: 93 });
  const redRes = runTicks(redEngine, 80);
  assert.ok(redRes.events.some((e) => e.type === 'referee_whistle' && e.action === 'red'));
  assert.ok(redRes.events.some((e) => e.type === 'damage' && e.kind === 'referee_red' && e.amount === 16));
  assert.ok(redRes.snapshot.balls[1].status.stasisTicks > 0, '红牌目标应进入禁闭定身状态');
});

test('裁判：禁令持续 10 秒，结束后才冷却 7 秒，间歇期不判罚', () => {
  const engine = new MatchEngine({ seed: 7, seats: [{ roleKey: 'referee' }, { roleKey: 'sword' }] });
  engine.dispatch({ type: 'start' });
  const decrees = [];
  const cardsOffDuty = [];
  let ruleTicks = 0;
  for (let i = 0; i < 2400; i++) {
    const { snapshot, events } = engine.step(1);
    const { rule } = snapshot.balls[0].telemetry;
    if (rule && decrees.length === 1) ruleTicks += 1;
    for (const e of events) {
      if (e.type !== 'referee_whistle') continue;
      if (e.action === 'decree') decrees.push({ tick: e.tick, rule: e.rule });
      else if (!rule) cardsOffDuty.push(e);
    }
  }
  assert.equal(decrees.length, 2);
  assert.equal(decrees[1].tick - decrees[0].tick, 1200 + 840);
  assert.notEqual(decrees[0].rule, decrees[1].rule, '连续两次禁令不重复');
  assert.equal(ruleTicks, 1200);
  assert.deepEqual(cardsOffDuty, []);
});

test('裁判：禁止碰人对任意席位生效，每次新接触判一次', () => {
  const cardsFor = (seats, place) => {
    const engine = new MatchEngine({ seed: 7, seats: seats.map((roleKey) => ({ roleKey })) });
    engine.dispatch({ type: 'start' });
    engine.step(1);
    const saved = engine.exportState();
    const ref = saved.balls[seats.indexOf('referee')];
    Object.assign(ref.roleState, { age: 0, rule: 'no_touch', ruleUntil: 1200 });
    saved.balls.forEach((b, i) => Object.assign(b, { y: 250, vx: 0, vy: 0, ...place[i] }));
    engine.importState(saved);
    const events = [];
    for (let i = 0; i < 40; i++) events.push(...engine.step(1).events);
    return events.filter((e) => e.type === 'referee_whistle' && e.action === 'yellow').length;
  };
  const near = [{ x: 300 }, { x: 380, vx: -210 }];
  assert.equal(cardsFor(['referee', 'time'], near), 1, '裁判在前席，敌人撞裁判');
  assert.equal(cardsFor(['time', 'referee'], near), 1, '裁判在后席');
  assert.equal(cardsFor(['referee', 'time', 'time'], [{ x: 800 }, ...near]), 2, '两名敌人相撞各吃一张');
  assert.equal(cardsFor(['referee', 'time'], [{ x: 300 }, { x: 700 }]), 0, '没碰人不判罚');
});

test('垂钓者：随机抛竿漂浮 2.5 秒（300 tick）、咬钩猛拽 13 伤、空军随机钓起河豚/锦鲤/破靴子', () => {
  // 1. 抛竿落点随机且鱼钩漂浮正好 2.5 秒（300 tick）
  const castEngine = MatchEngine.createScenarioEngine('angler:0', { seed: 101 });
  const castRes = runTicks(castEngine, 40);
  assert.ok(castRes.events.some((e) => e.type === 'angler_hook' && e.action === 'cast'));
  assert.equal(castRes.snapshot.balls[0].telemetry.hookActive, true);
  assert.ok(castRes.snapshot.balls[0].telemetry.hookTicks > 280, '鱼钩应漂浮 2.5 秒（300 tick）');

  // 2. 敌人撞上浮漂咬钩：猛拽向垂钓者并受 13 点伤害
  const biteEngine = MatchEngine.createScenarioEngine('angler:1', { seed: 102 });
  const biteRes = runTicks(biteEngine, 100);
  assert.ok(biteRes.events.some((e) => e.type === 'angler_hook' && e.action === 'bite'));
  assert.ok(biteRes.events.some((e) => e.type === 'damage' && e.kind === 'angler_yank' && e.amount === 13));
  assert.equal(biteRes.snapshot.balls[0].telemetry.hookActive, false);

  // 3. 空军收竿钓起膨胀河豚：鼓气 0.5 秒（60 tick）后爆炸，14 点范围伤害
  const pufferEngine = MatchEngine.createScenarioEngine('angler:2', { seed: 103 });
  const inflating = runTicks(pufferEngine, 85);
  assert.equal(inflating.snapshot.balls[0].roleState.puffers.length, 1);
  assert.ok(!inflating.events.some((e) => e.type === 'damage'), '鼓气期间不造成伤害');
  const pufferRes = runTicks(pufferEngine, 10);
  assert.ok(pufferRes.events.some((e) => e.type === 'angler_hook' && e.action === 'puffer_blast'));
  assert.equal(pufferRes.events.find((e) => e.type === 'area_blast').radius, 177, '爆炸半径为原来的 1.5 倍');
  assert.ok(pufferRes.events.some((e) => e.type === 'damage' && e.kind === 'angler_puffer' && e.amount === 14));

  // 4. 空军收竿钓起破靴子：弹墙飞出砸伤敌人 11 点
  const bootEngine = MatchEngine.createScenarioEngine('angler:3', { seed: 104 });
  const bootRes = runTicks(bootEngine, 120);
  assert.ok(bootRes.events.some((e) => e.type === 'angler_hook' && e.action === 'boot'));
  assert.ok(bootRes.events.some((e) => e.type === 'damage' && e.kind === 'angler_boot' && e.amount === 11));
});

test('垂钓者：逃出范围躲开河豚；靴子越落空越容易飞向敌人附近，仍可能落空', () => {
  const setup = (rs, enemy) => {
    const engine = MatchEngine.createScenarioEngine('angler:0', { seed: 5 });
    const saved = engine.exportState();
    Object.assign(saved.balls[0].roleState, { age: 0 }, rs);
    Object.assign(saved.balls[1], { vx: 0, vy: 0, ...enemy });
    engine.importState(saved);
    return engine;
  };
  const puffer = { x: 200, y: 110, radius: 177, born: 0, burstTick: 60 };
  const hurt = (x) => runTicks(setup({ puffers: [puffer] }, { x, y: 110 }), 70).events
    .some((e) => e.type === 'damage' && e.kind === 'angler_puffer');
  assert.equal(hurt(395), true);
  assert.equal(hurt(415), false, '范围外不受伤');

  const boot = { x: 60, y: 190, vx: 0, vy: 0, angle: 0, lifeTicks: 2 };
  const missed = runTicks(setup({ boots: [boot], bootLuck: 0.5 }, { x: 500, y: 110 }), 3);
  assert.equal(missed.snapshot.balls[0].roleState.bootLuck, 0.75);
  assert.equal(missed.snapshot.balls[1].hp, missed.snapshot.balls[1].maxHp);
  const landed = runTicks(setup({ boots: [{ ...boot, x: 500, y: 110, lifeTicks: 50 }], bootLuck: 1 }, { x: 500, y: 110 }), 1);
  assert.equal(landed.snapshot.balls[0].roleState.bootLuck, 0.5);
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
