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

test('爆破手：装弹不传弹、每传一次 +5 伤害、自持爆炸仅受 25% 伤害且波及周围敌人', () => {
  // 1. 装弹演示全程不触发传弹，且初始定时为 6.5 秒（780 tick）
  const armEngine = MatchEngine.createScenarioEngine('bomber:0', { seed: 51 });
  const armRes = runTicks(armEngine, 312);
  assert.ok(armRes.events.some((e) => e.type === 'bomber_bomb' && e.action === 'arm'));
  assert.equal(armRes.events.some((e) => e.type === 'bomber_bomb' && e.action === 'pass'), false, '装弹演示不应出现传弹');
  assert.equal(armRes.snapshot.balls[0].telemetry.carrierId, 1);
  assert.ok(armRes.snapshot.balls[0].telemetry.bombTicks > 480, '定时炸弹应延长至 6.5 秒（780 tick）');
  assert.equal(armRes.snapshot.balls[0].roleState.age, 0, '炸弹未引爆前不应推进下一次装弹冷却');

  // 2. 碰撞传弹且倒计时不重置、passes 递增
  const passEngine = MatchEngine.createScenarioEngine('bomber:1', { seed: 52 });
  const passRes = runTicks(passEngine, 120);
  assert.ok(passRes.events.some((e) => e.type === 'bomber_bomb' && e.action === 'pass'));
  assert.equal(passRes.snapshot.balls[0].telemetry.carrierId, 2);
  assert.ok(passRes.snapshot.balls[0].roleState.bomb.passes >= 1);
  assert.ok(passRes.snapshot.balls[0].telemetry.bombTicks < 360, '传弹后倒计时应继续递减不重置');

  // 3. 归零引爆：持有者受 20 伤、波及周围敌人受 14 伤
  const blastEngine = MatchEngine.createScenarioEngine('bomber:3', { seed: 53 });
  const blastRes = runTicks(blastEngine, 110);
  assert.ok(blastRes.events.some((e) => e.type === 'bomber_bomb' && e.action === 'detonate'));
  const damages = blastRes.events.filter((e) => e.type === 'damage' && e.kind === 'bomber_blast');
  assert.ok(damages.some((d) => d.targetId === 2 && d.amount === 20));
  assert.ok(damages.some((d) => d.targetId === 3 && d.amount === 14));

  // 4. 传递 2 次后在自己身上引爆：伤害基准 20 + 2×5 = 30，自身仅吃 25%（8 点），周围敌人照常吃 14 + 2×5 = 24 点
  const selfEngine = new MatchEngine({
    width: 600,
    height: 360,
    seed: 54,
    seats: [{ roleKey: 'bomber' }, { roleKey: 'sword' }],
  });
  selfEngine.dispatch({ type: 'start' });
  const saved = selfEngine.exportState();
  saved.balls[0].x = 260; saved.balls[0].y = 180; saved.balls[0].vx = 0; saved.balls[0].vy = 0;
  saved.balls[0].roleState.bomb = { carrierId: 1, explodeAt: 10, passReadyAt: 100, passes: 2 };
  saved.balls[1].x = 340; saved.balls[1].y = 180; saved.balls[1].vx = 0; saved.balls[1].vy = 0;
  selfEngine.importState(saved);
  const selfRes = runTicks(selfEngine, 12);
  const selfDamages = selfRes.events.filter((e) => e.type === 'damage' && e.kind === 'bomber_blast');
  assert.ok(selfDamages.some((d) => d.targetId === 1 && d.amount === 8), '自爆自身应仅受 25%（round(30*0.25)=8）');
  assert.ok(selfDamages.some((d) => d.targetId === 2 && d.amount === 24), '周围敌人应受 14 + 2*5 = 24 点范围伤害');
});

test('拟态箱：真宝回血加盾、敌人撞开拟态怪受 15 伤、本体激怒变成移动咬人箱', () => {
  // 1. 真宝回血 5 + 护盾 3
  const spawnEngine = new MatchEngine({ seed: 5, seats: [{ roleKey: 'chest' }, { roleKey: 'ghost' }] });
  spawnEngine.dispatch({ type: 'start' });
  const spawnTicks = [];
  for (let i = 0; i < 2160; i++) {
    // 清除碰撞，只看刷箱节奏与上限。
    const saved = spawnEngine.exportState();
    saved.balls.forEach((b, n) => Object.assign(b, { x: n ? 960 : 30, y: n ? 30 : 30, vx: 0, vy: 0, hp: b.maxHp }));
    spawnEngine.importState(saved);
    const { events, snapshot } = spawnEngine.step(1);
    for (const e of events) if (e.type === 'chest_trigger' && e.action === 'spawn') spawnTicks.push(e.tick);
    assert.ok(snapshot.balls[0].telemetry.chests <= 5);
  }
  assert.deepEqual(spawnTicks.slice(1).map((t, i) => t - spawnTicks[i]), [360, 360, 360, 360]);

  const treasureEngine = MatchEngine.createScenarioEngine('chest:1', { seed: 61 });
  const treasureRes = runTicks(treasureEngine, 120);
  assert.ok(treasureRes.events.some((e) => e.type === 'chest_trigger' && e.action === 'treasure'));
  assert.ok(treasureRes.snapshot.balls[0].hp >= 75);
  assert.ok(treasureRes.snapshot.balls[0].shield >= 3);

  // 2. 敌人撞开拟态怪被咬 15 伤
  const biteEngine = MatchEngine.createScenarioEngine('chest:2', { seed: 62 });
  const biteRes = runTicks(biteEngine, 120);
  assert.ok(biteRes.events.some((e) => e.type === 'chest_trigger' && e.action === 'bite'));
  assert.ok(biteRes.events.some((e) => e.type === 'damage' && e.kind === 'chest_bite' && e.amount === 15));

  // 3. 本体撞到拟态怪将其激怒为移动咬人箱并咬伤敌人 17 点
  const enrageEngine = MatchEngine.createScenarioEngine('chest:3', { seed: 63 });
  const enrageRes = runTicks(enrageEngine, 200);
  assert.ok(enrageRes.events.some((e) => e.type === 'chest_trigger' && e.action === 'enrage'));
  assert.ok(enrageRes.events.some((e) => e.type === 'damage' && e.kind === 'chest_bite' && e.amount === 17));
});

test('泡泡师：随机吹泡、双泡融合巨泡、包裹敌人且飞弹戳破翻倍炸裂', () => {
  // 1. 吹出 2 个泡泡
  const blowEngine = MatchEngine.createScenarioEngine('bubble:0', { seed: 71 });
  const blowRes = runTicks(blowEngine, 50);
  assert.ok(blowRes.events.some((e) => e.type === 'bubble_pop' && e.action === 'blow'));
  assert.equal(blowRes.snapshot.balls[0].telemetry.bubbles, 2);

  // 2. 双泡融合为巨型泡泡
  const mergeEngine = MatchEngine.createScenarioEngine('bubble:2', { seed: 72 });
  const mergeRes = runTicks(mergeEngine, 60);
  assert.ok(mergeRes.events.some((e) => e.type === 'bubble_pop' && e.action === 'merge'));
  assert.equal(mergeRes.snapshot.balls[0].telemetry.giants, 1);

  // 3. 巨型泡泡被飞弹戳破造成 16 点范围水花伤
  const popEngine = MatchEngine.createScenarioEngine('bubble:3', { seed: 73 });
  const popRes = runTicks(popEngine, 100);
  assert.ok(popRes.events.some((e) => e.type === 'bubble_pop' && e.action === 'giant_pop'));
  assert.ok(popRes.events.some((e) => e.type === 'damage' && e.kind === 'bubble_pop' && e.amount === 16));
});

test('模仿者：稳定持续 13.5 秒、至少放过技能才换形、真实委托执行原角色技能（如缝魂针/剑客斩）', () => {
  // 1. 定时随机变身并获得 3 点护盾，且形态持续约 13.5 秒（> 1500 tick）
  const formEngine = MatchEngine.createScenarioEngine('mimic:0', { seed: 81 });
  const formRes = runTicks(formEngine, 50);
  assert.ok(formRes.events.some((e) => e.type === 'mimic_copy' && e.action === 'copy'));
  assert.ok(formRes.snapshot.balls[0].telemetry.copiedKey != null);
  assert.ok(formRes.snapshot.balls[0].telemetry.copyTicksRemaining > 1500, '单次变身应稳定持续 13.5 秒');
  assert.equal(formRes.snapshot.balls[0].shield, 3);

  // 2. 模仿缝魂师时真实触发缝魂师的 stitch_needle 射针钉墙，同步缝魂师冷却，并标记 hasCastSkill = true
  const castEngine = MatchEngine.createScenarioEngine('mimic:1', { seed: 82 });
  assert.equal(castEngine.snapshot().balls[0].telemetry.castTicksRemaining, 30, '应同步显示被模仿角色（缝魂师）的真实技能冷却');
  const castRes = runTicks(castEngine, 120);
  assert.ok(castRes.events.some((e) => e.type === 'stitch_needle' && e.action === 'shoot'), '模仿缝魂师应真实射出缝魂针');
  assert.ok(castRes.events.some((e) => e.type === 'stitch_needle' && e.action === 'pin'), '模仿缝魂师的缝魂针应真实钉墙');
  assert.equal(castRes.snapshot.balls[0].roleState.hasCastSkill, true, '释放技能后应标记 hasCastSkill 为 true');

  // 3. 变身期间未到指定时间（18 秒），即使已放过技能且撞到其他球也不会换形
  const lockEngine = new MatchEngine({
    width: 600,
    height: 360,
    seed: 85,
    seats: [{ roleKey: 'mimic' }, { roleKey: 'bomber' }],
  });
  lockEngine.dispatch({ type: 'start' });
  const lockSaved = lockEngine.exportState();
  lockSaved.balls[0].x = 200; lockSaved.balls[0].y = 180; lockSaved.balls[0].vx = 260; lockSaved.balls[0].vy = 0;
  lockSaved.balls[0].roleState = {
    age: 0,
    copiedKey: 'sword',
    copyUntil: 1500,
    switchReadyAt: 1500,
    forceSwitchAt: 3000,
    hasCastSkill: true,
    subState: { stacks: 2, attack: 9, tier: 0 },
    glassHits: {},
  };
  lockSaved.balls[1].x = 310; lockSaved.balls[1].y = 180; lockSaved.balls[1].vx = -220; lockSaved.balls[1].vy = 0;
  lockEngine.importState(lockSaved);
  const lockRes = runTicks(lockEngine, 60);
  assert.equal(lockRes.snapshot.balls[0].telemetry.copiedKey, 'sword', '变身期间未到指定时间接触其他球不应换形');

  // 3. 未释放过技能前，即使 copyUntil 已到期也不会提前换形
  const holdEngine = new MatchEngine({
    width: 600,
    height: 360,
    seed: 84,
    seats: [{ roleKey: 'mimic' }, { roleKey: 'sword' }],
  });
  holdEngine.dispatch({ type: 'start' });
  const holdSaved = holdEngine.exportState();
  holdSaved.balls[0].x = 120; holdSaved.balls[0].y = 180; holdSaved.balls[0].vx = 0; holdSaved.balls[0].vy = 0;
  holdSaved.balls[0].roleState = {
    age: 0,
    copiedKey: 'sword',
    copyUntil: 10,
    switchReadyAt: 0,
    forceSwitchAt: 3000,
    hasCastSkill: false,
    subState: { stacks: 0, attack: 1, tier: 0 },
    glassHits: {},
  };
  holdSaved.balls[1].x = 480; holdSaved.balls[1].y = 180; holdSaved.balls[1].vx = 0; holdSaved.balls[1].vy = 0;
  holdEngine.importState(holdSaved);
  const holdRes = runTicks(holdEngine, 40);
  assert.equal(holdRes.snapshot.balls[0].telemetry.copiedKey, 'sword', '未释放过技能前不应提前结束当前变身');

  // 4. 接触真实敌人偷师：未变身时撞到剑客直接复制剑客形态并同步 subState
  const stealEngine = new MatchEngine({
    width: 600,
    height: 360,
    seed: 83,
    seats: [{ roleKey: 'mimic' }, { roleKey: 'sword' }],
  });
  stealEngine.dispatch({ type: 'start' });
  const saved = stealEngine.exportState();
  saved.balls[0].x = 200; saved.balls[0].y = 180; saved.balls[0].vx = 260; saved.balls[0].vy = 0;
  saved.balls[1].x = 320; saved.balls[1].y = 180; saved.balls[1].vx = -220; saved.balls[1].vy = 0;
  stealEngine.importState(saved);
  const stealRes = runTicks(stealEngine, 60);
  assert.ok(stealRes.events.some((e) => e.type === 'mimic_copy' && e.action === 'copy' && e.roleKey === 'sword'));
  assert.equal(stealRes.snapshot.balls[0].telemetry.copiedKey, 'sword');
  // 5. 模仿剑客时真实撞墙叠层并在碰撞先手阶段触发 sword_slash 斩击伤害
  const swordMimicEngine = new MatchEngine({
    width: 600,
    height: 360,
    seed: 86,
    seats: [{ roleKey: 'mimic' }, { roleKey: 'gladiator' }],
  });
  swordMimicEngine.dispatch({ type: 'start' });
  const smSaved = swordMimicEngine.exportState();
  smSaved.balls[0].x = 200; smSaved.balls[0].y = 180; smSaved.balls[0].vx = 260; smSaved.balls[0].vy = 0;
  smSaved.balls[0].roleState = {
    age: 0,
    copiedKey: 'sword',
    copyUntil: 1620,
    switchReadyAt: 1620,
    forceSwitchAt: 2400,
    hasCastSkill: false,
    subState: { stacks: 4 },
    glassHits: {},
  };
  smSaved.balls[1].x = 300; smSaved.balls[1].y = 180; smSaved.balls[1].vx = -200; smSaved.balls[1].vy = 0;
  swordMimicEngine.importState(smSaved);
  const smRes = runTicks(swordMimicEngine, 40);
  assert.ok(smRes.events.some((e) => e.type === 'sword_slash' && e.ballId === 1 && e.damage === 18), '模仿剑客 4 层应打出 18 点剑客斩击伤害');
  assert.ok(smRes.events.some((e) => e.type === 'damage' && e.kind === 'sword_slash' && e.amount === 18));

  // 6. 模仿建筑师时放置的墙能正常被敌方触碰反弹并结算墙伤
  const wallMimicEngine = new MatchEngine({
    width: 600,
    height: 360,
    seed: 87,
    seats: [{ roleKey: 'mimic' }, { roleKey: 'sword' }],
  });
  wallMimicEngine.dispatch({ type: 'start' });
  const wmSaved = wallMimicEngine.exportState();
  wmSaved.balls[0].x = 120; wmSaved.balls[0].y = 180; wmSaved.balls[0].vx = 0; wmSaved.balls[0].vy = 0;
  wmSaved.balls[0].roleState = {
    age: 0,
    copiedKey: 'builder',
    copyUntil: 1620,
    switchReadyAt: 1620,
    forceSwitchAt: 2400,
    hasCastSkill: true,
    subState: { age: 0, collapse: 0 },
    glassHits: {},
  };
  wmSaved.balls[1].x = 390; wmSaved.balls[1].y = 180; wmSaved.balls[1].vx = -220; wmSaved.balls[1].vy = 0;
  wmSaved.entities.walls = [{
    eid: 9001,
    kind: 'wall',
    ownerId: 1,
    ownerSlotIndex: 0,
    born: 0,
    life: 999999,
    axis: 'x',
    x: 300,
    y: 180,
    hp: 3,
    lockIds: {},
  }];
  wallMimicEngine.importState(wmSaved);
  const wmRes = runTicks(wallMimicEngine, 45);
  assert.ok(wmRes.snapshot.balls[1].vx > 0, '敌方撞到模仿者放置的建筑师墙应被反弹');
  assert.ok(wmRes.events.some((e) => e.type === 'damage' && e.kind === 'builder_wall' && e.targetId === 2), '敌方撞墙应受到建筑师墙伤');
});

test('四名新角色 4 球混战：同种子确定性一致且支持 JSON 存档往返续跑', () => {
  const opts = {
    width: 900,
    height: 540,
    seed: 20261225,
    seats: [
      { roleKey: 'bomber' },
      { roleKey: 'chest' },
      { roleKey: 'bubble' },
      { roleKey: 'mimic' },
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
