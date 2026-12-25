// 跨角色克制专项（阶段 2.1 第 ③ 层验证）。
// 11 组克制点逐条落断言；基线的白盒操作（手动调 rage()/attract()/heartbreak() 等）
// 在引擎黑盒下统一用 exportState → 修改 → importState 摆位（含 charmUntil/furyUntil/
// grapple 等通用状态注入）复现。依赖并行子任务交付的角色细节以 {skip} 显式标注。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { ROLE_CATALOG } from '../../src/config/catalog.js';
import { SHIELD_PARRY_TICKS } from '../../src/config/constants.js';

/** 黑盒摆位：导出状态 → 修改球体字段 → 灌回。 */
function place(engine, mutate) {
  const saved = JSON.parse(JSON.stringify(engine.exportState()));
  mutate(saved.balls, saved);
  engine.importState(saved);
}

/** 双球贴身对峙摆位。 */
function faceOff(balls, gap = 20, midX = 500, y = 260) {
  balls[0].x = midX - gap / 2;
  balls[0].y = y;
  balls[1].x = midX + gap / 2;
  balls[1].y = y;
  balls[0].vx = balls[0].vy = 0;
  balls[1].vx = balls[1].vy = 0;
}

test('克制②：菜刀破甲削盾不触发壁垒格挡与碎盾反伤', () => {
  // 剑客 5 层（tier 1）先手：破甲直削 4 点盾（不经伤害管线）→ 主伤害 22 全部入血。
  // 若破甲误走格挡管线，壁垒会 parry 减 2 并在盾破时反伤——断言两者都不发生。
  const engine = new MatchEngine({
    seats: [{ roleKey: 'sword' }, { roleKey: 'shield' }],
    seed: 1,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls, saved) => {
    faceOff(balls, 20);
    balls[0].roleState.stacks = 5; // attack = 1+20+1 = 22，tier 1
    balls[1].shield = 4;
    balls[1].guardTick = saved.tick; // 完美格挡窗口开着（但破甲不进管线）
  });
  const { events } = engine.step(1);
  const snap = engine.snapshot();
  // 破甲 4 + 主伤害 22 + 穿盾削伤 1 = 壁垒损 23 血、盾归零
  assert.equal(snap.balls[1].hp, snap.balls[1].maxHp - 23, '破甲直削后主伤害全额入血');
  assert.equal(snap.balls[1].shield, 0);
  assert.ok(
    !events.some((e) => e.type === 'shield_block'),
    '破甲削掉的盾不得触发 shield_block（格挡）事件',
  );
  assert.ok(
    !events.some((e) => e.type === 'shield_break'),
    '破甲归零不得触发碎盾反伤',
  );
  // 剑客吃到的反馈：穿盾削伤 1 + 壁垒盾击（盾空 cost=0 → bashBase 11）
  assert.equal(snap.balls[0].hp, snap.balls[0].maxHp - 12);
  assert.equal(snap.balls[0].roleState.stacks, 0, '出刀后叠层清零');
});

test('克制③：剑客正被目标魅惑着时刀伤 ×0.65 向上取整', () => {
  // 6 层 attack = 26 → ceil(26 × 0.65) = 17（未受魅时为 26）
  const engine = new MatchEngine({
    seats: [{ roleKey: 'sword' }, { roleKey: 'shield' }],
    seed: 1,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls, saved) => {
    faceOff(balls, 20);
    balls[0].roleState.stacks = 6;
    balls[0].charmUntil = saved.tick + 50; // 剑客正被壁垒魅惑着
    balls[0].charmerId = balls[1].id;
    balls[1].shield = 0;
  });
  engine.step(1);
  const snap = engine.snapshot();
  assert.equal(snap.balls[1].hp, snap.balls[1].maxHp - 18, '魅惑刀伤 17 + 穿盾削伤 1');
});

test('克制④a：壁垒 44 tick 完美格挡窗口内受伤减 2', () => {
  // 风伤含盾值加成（9+floor(shield×0.8)）；窗口内每伤减 2 再由护盾吸收。
  // shield=10：伤 17 → 窗口内 17-2=15 吸 10 破盾余 5 入血；窗口外 17 吸 10 余 7 入血。
  // 两组仅差 parry 的 2 点——完美格挡的核心契约。
  const engine = new MatchEngine({
    seats: [{ roleKey: 'wind' }, { roleKey: 'shield' }],
    seed: 3,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls, saved) => {
    balls[0].x = 400;
    balls[0].y = 260;
    balls[0].vx = 0;
    balls[0].vy = 0;
    balls[0].roleState.cool = 719; // 立即强制爆发（WIND_READY_TICKS=360，窗口内单波）
    balls[1].x = 490;
    balls[1].y = 260;
    balls[1].vx = 0;
    balls[1].vy = 0;
    balls[1].shield = 10;
    balls[1].guardTick = saved.tick; // 格挡窗口开启
  });
  const { events } = engine.step(20);
  const snap = engine.snapshot();
  assert.equal(snap.balls[1].hp, snap.balls[1].maxHp - 5, '窗口内：17-2=15 吸 10 余 5 入血');
  assert.equal(snap.balls[1].shield, 0);
  const blocks = events.filter((e) => e.type === 'shield_block');
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].parried, 2, '窗口内 parry 减 2');
  assert.equal(blocks[0].absorbed, 10);
  // 对照：窗口外（guardTick 过去超过 44 tick）不减 2，足额 17 吸 10 余 7 入血
  place(engine, (balls, saved) => {
    balls[1].shield = 10;
    balls[1].guardTick = saved.tick - SHIELD_PARRY_TICKS - 1;
    balls[1].x = 490;
    balls[1].y = 260;
    balls[1].vx = 0;
    balls[1].vy = 0;
    balls[0].x = 400;
    balls[0].y = 260;
    balls[0].vx = 0;
    balls[0].vy = 0;
    balls[0].roleState.cool = 719;
  });
  const { events: plainWindow } = engine.step(20);
  const snap2 = engine.snapshot();
  // place 不重置 hp：第二段从第一段末（maxHp-5）起步，再足额入血 7
  assert.equal(snap2.balls[1].hp, snap.balls[1].hp - 7, '窗口外足额 17 吸 10 余 7 入血');
  const blocks2 = plainWindow.filter((e) => e.type === 'shield_block');
  assert.equal(blocks2.length, 1);
  assert.equal(blocks2[0].parried, 0, '窗口外不得出现 parry');
  assert.equal(blocks2[0].absorbed, 10);
});

test('克制④b：远距（>120）碎盾反伤降为 75%', () => {
  // 风伤 9 打爆 2 点盾 → 碎盾反伤 8（blocks=1 → 无加成）；风心距目标 >120 → floor(8×0.75)=6。
  const engine = new MatchEngine({
    seats: [{ roleKey: 'wind' }, { roleKey: 'shield' }],
    seed: 3,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls, saved) => {
    balls[0].x = 100;
    balls[0].y = 260;
    balls[0].vx = 0;
    balls[0].vy = 0;
    balls[0].roleState.cool = 719;
    balls[1].x = 340; // 相距 240，在风圈内且超过远距反伤阈值
    balls[1].y = 260;
    balls[1].vx = 0;
    balls[1].vy = 0;
    balls[1].shield = 2;
    balls[1].blocks = 1;
    balls[1].guardTick = saved.tick - SHIELD_PARRY_TICKS - 1; // 窗口外
  });
  const { events } = engine.step(50);
  const snap = engine.snapshot();
  const breaks = events.filter((e) => e.type === 'shield_break');
  assert.equal(breaks.length, 1, '碎盾恰发生一次');
  // 破盾时 blocks 先自增（注入 1 → 2）：counter = 8 + 1×min(3, 2-1) = 9
  assert.equal(breaks[0].counterDamage, 9, '反伤基数 9（blocks=2 含破盾自增）');
  assert.equal(snap.balls[1].hp, snap.balls[1].maxHp - 8, '穿盾后余量 8 入血');
  assert.equal(snap.balls[1].shield, 0);
  const counters = events.filter(
    (e) => e.type === 'damage' && e.kind === 'shield_counter' && e.targetId === snap.balls[0].id,
  );
  assert.equal(counters.length, 1, '施法者承受碎盾反伤');
  assert.equal(counters[0].amount, 6, '远距 >120：floor(8 × 0.75) = 6');
  assert.equal(counters[0].sourceId, null, '反伤不归属来源（无递归通道）');
});

test('克制④c：双壁垒互破盾反伤无递归（反伤不归属来源）', () => {
  const engine = new MatchEngine({
    seats: [{ roleKey: 'shield' }, { roleKey: 'shield' }],
    seed: 1,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls, saved) => {
    faceOff(balls, 20);
    balls[0].shield = 30;
    balls[0].blocks = 1;
    balls[0].guardTick = saved.tick - SHIELD_PARRY_TICKS - 1;
    balls[1].shield = 2;
    balls[1].blocks = 1;
    balls[1].guardTick = saved.tick - SHIELD_PARRY_TICKS - 1;
  });
  const { events } = engine.step(1); // 必须正常返回：反伤链在此终止
  const snap = engine.snapshot();
  const breaks = events.filter((e) => e.type === 'shield_break');
  assert.ok(breaks.length >= 1, '至少一次碎盾');
  assert.ok(breaks.length <= 2, '反伤不归属来源：至多两球各碎一次，无递归');
  assert.ok(
    events.filter((e) => e.type === 'damage' && e.kind === 'shield_counter').length
      + events.filter((e) => e.type === 'shield_block' && e.sourceId == null).length
      === breaks.length,
    '每次碎盾的反伤都恰结算一次（被盾吸收记 shield_block sourceId null、穿透记 damage）',
  );
  assert.ok(snap.balls[0].alive && snap.balls[1].alive, '双方存活（反伤被盾/血量吸收）');
});

test('克制⑥：魅心心碎解除魅惑并致死（打断吸血链路）', () => {
  // 冻结分支语义（等价基线）：被魅者冻结、魅惑者未冻结时相撞 → heartbreakPair
  // 结算心碎 22（+盾×0.6）并解除魅惑；吸血依赖 grapple 与双方存活，致死即打断。
  // 注：含咬合球的碰撞对走咬合分支（等价基线分支序），心碎与物理咬合在碰撞层互斥，
  // 咬合释放由 finalizeDeath 统一承载（克制⑦同链路）。
  const engine = new MatchEngine({
    width: 700,
    height: 520,
    seats: [{ roleKey: 'charm' }, { roleKey: 'vampire' }],
    seed: 5,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls, saved) => {
    balls[0].x = 500; // 魅心（移动方，未冻结——心碎要求魅惑者不在冻结中）
    balls[0].y = 260;
    balls[0].vx = 0;
    balls[0].vy = 0;
    balls[1].x = 550; // 被魅的吸血鬼（冻结，等着被撞；间距 50 < 2×半径 56 已重叠）
    balls[1].y = 260;
    balls[1].vx = 0;
    balls[1].vy = 0;
    balls[1].hp = 20; // 心碎 22 可致死
    balls[1].shield = 0;
    balls[1].frozenTicks = 30;
    balls[1].charmUntil = saved.tick + 300;
    balls[1].charmerId = balls[0].id;
  });
  const { events } = engine.step(2);
  const snap = engine.snapshot();
  const heartbreaks = events.filter((e) => e.type === 'charm_heartbreak');
  assert.ok(heartbreaks.length >= 1, '心碎必须结算');
  assert.equal(heartbreaks[0].sourceId, snap.balls[0].id, '魅惑者是伤害源');
  assert.equal(heartbreaks[0].targetId, snap.balls[1].id);
  assert.equal(heartbreaks[0].damage, 19, '穿盾削伤 1 先行（20→19），心碎 22 钳到 19');
  assert.equal(snap.balls[1].alive, false, '心碎 22 点打死残血吸血鬼');
  const exported = engine.exportState();
  assert.equal(exported.balls[1].charmerId, null, '心碎解除魅惑（吸血链路打断）');
  assert.equal(snap.balls[0].alive, true);
});

test('克制⑤a：炼金定身（stasis）是纯定身，碰撞不触发碎冰', () => {
  const engine = new MatchEngine({
    seats: [{ roleKey: 'portal' }, { roleKey: 'garden' }],
    seed: 1,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls, saved) => {
    faceOff(balls, 20);
    balls[1].stasisUntil = saved.tick + 50; // 定身中
  });
  engine.step(1);
  const snap = engine.snapshot();
  assert.equal(snap.balls[1].hp, snap.balls[1].maxHp - 1, '定身球只吃穿盾削伤 1，无碎冰 20');
  assert.equal(snap.balls[1].status.stasisTicks > 0, true, '定身仍在持续');
});

test('克制⑤b：冻结（frozen）被撞提前解冻并碎裂', () => {
  // 碰撞把 frozenTicks 压到 1 并标记 fractured；下一 tick processFrozen（order 60）
  // 解冻结算：碎裂 31 + 碎裂标记加成 7（满血 105 > 60 无低血加成）= 38。
  const engine = new MatchEngine({
    seats: [{ roleKey: 'portal' }, { roleKey: 'garden' }],
    seed: 1,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls) => {
    faceOff(balls, 20);
    balls[1].frozenTicks = 3;
  });
  const { events } = engine.step(2);
  const snap = engine.snapshot();
  // 穿盾削伤 1（touch）+ 碎裂 31 + fractured 加成 7 = 39
  assert.equal(snap.balls[1].hp, snap.balls[1].maxHp - 39, '碎裂 31+7 加穿盾削伤 1');
  const shatter = events.find((e) => e.type === 'frost_shatter');
  assert.ok(shatter, 'frost_shatter 事件必须发出');
  assert.equal(shatter.damage, 38, '碎裂伤害 31 + fractured 7');
  assert.equal(shatter.fracturedBonus, true);
});

test('克制⑦（部分）：球体阵亡清理自有部署物并统一发射 deployable_destroyed', () => {
  const engine = new MatchEngine({
    seats: [{ roleKey: 'sword' }, { roleKey: 'portal' }],
    seed: 1,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls, saved) => {
    faceOff(balls, 20);
    balls[0].roleState.stacks = 15; // attack = 1+60+3 = 64
    balls[1].hp = 50;
    // 手工登记一个时空使自有传送门（等价 spawnEntity 的记录结构）
    saved.entities.portals.push({
      eid: 9001,
      kind: 'portal',
      ownerId: balls[1].id,
      ownerSlotIndex: balls[1].slotIndex,
      born: saved.tick,
      life: 99999,
      x: 300,
      y: 200,
    });
  });
  const { events } = engine.step(1);
  const snap = engine.snapshot();
  assert.equal(snap.balls[1].alive, false, '64 点斩击秒杀 50 血时空使');
  const destroyed = events.filter((e) => e.type === 'deployable_destroyed');
  assert.equal(destroyed.length, 1, '阵亡清理恰摧毁一个自有部署物');
  assert.equal(destroyed[0].entityKind, 'portal');
  assert.equal(destroyed[0].ownerId, snap.balls[1].id);
  assert.equal(destroyed[0].destroyerId, snap.balls[0].id);
  assert.equal(snap.entities.portals.length, 0, '传送门已从场地移除');
});

test('克制⑧a：镜像复刻分桶与冻结契约逐角色对齐', () => {
  // restore=[1,4,12,22] shield=[3,16] slow=[5,7,14,17] reverse=[8,9,18]
  // glass=[6,10,11,15,20,23,24] none=其余（基线 expansion/mirror.js 五桶 + none）
  const tagByLegacyId = {
    25: 'restore', 26: 'glass', 27: 'glass', 28: 'reverse', 29: 'restore', 30: 'reverse',
    31: 'glass', 32: 'shield', 33: 'slow', 34: 'glass', 35: 'reverse', 36: 'slow', 37: 'glass', 38: 'glass',
    39: 'glass', 40: 'reverse', 41: 'glass',
    42: 'slow', 43: 'glass', 44: 'slow', 45: 'restore', 46: 'reverse', 47: 'slow', 48: 'restore',
    49: 'reverse', 50: 'restore', 51: 'glass', 52: 'reverse', 53: 'slow',
    1: 'restore', 4: 'restore', 12: 'restore', 22: 'restore',
    3: 'shield', 16: 'shield',
    5: 'slow', 7: 'slow', 14: 'slow', 17: 'slow',
    8: 'reverse', 9: 'reverse', 18: 'reverse',
    6: 'glass', 10: 'glass', 11: 'glass', 15: 'glass', 20: 'glass', 23: 'glass', 24: 'glass',
  };
  assert.equal(ROLE_CATALOG.length, 54);
  for (const meta of ROLE_CATALOG) {
    assert.equal(
      meta.mirrorTag,
      tagByLegacyId[meta.legacyId] ?? 'none',
      `角色 ${meta.key}（legacyId ${meta.legacyId}）镜像桶不符`,
    );
  }
});

test('克制⑨：傀儡链传伤同 tick 入队即结算（非递归单向）', () => {
  // 傀儡师 P 与 A/B 建链；A 被剑客 64 斩致死 → 死亡管线入队 ceil(50×0.4)=20，
  // 同 tick order 250 的 processThreads 立即把 20 伤传导给 B（shared 通道防再入队）。
  // victim/other 选召唤型角色（无 AI 移动）；other 离主目标 >300 避开 tier 3 剑气波。
  const engine = new MatchEngine({
    width: 700,
    height: 520,
    seats: [
      { roleKey: 'puppet' },
      { roleKey: 'portal' },
      { roleKey: 'garden' },
      { roleKey: 'sword' },
    ],
    seed: 1,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls, saved) => {
    const [puppet, victim, other, killer] = balls;
    faceOff([killer, victim], 20, 500, 260);
    puppet.x = 200;
    puppet.y = 260;
    puppet.vx = 0;
    puppet.vy = 0;
    other.x = 40;
    other.y = 60;
    other.vx = 0;
    other.vy = 0;
    victim.hp = 50;
    killer.roleState.stacks = 15; // attack = 64
    saved.entities.links.push({
      eid: 9002,
      kind: 'link',
      ownerId: puppet.id,
      ownerSlotIndex: puppet.slotIndex,
      born: saved.tick,
      life: 99999,
      aId: victim.id,
      bId: other.id,
      until: saved.tick + 300,
      x: 400,
      y: 260,
    });
  });
  const { events } = engine.step(1);
  const snap = engine.snapshot();
  const exported = engine.exportState();
  assert.equal(snap.balls[1].alive, false, '64 斩秒杀 50 血 victim');
  assert.equal(exported.transfers.length, 0, '同 tick 已结算清空（order 250）');
  assert.equal(snap.balls[2].hp, snap.balls[2].maxHp - 20, '另一端承接 ceil(50×0.4)=20');
  const transfer = events.find((e) => e.type === 'puppet_transfer');
  assert.ok(transfer, 'puppet_transfer 事件必须发出');
  assert.equal(transfer.targetId, snap.balls[2].id);
  assert.equal(transfer.transferredDamage, 20);
  // 非递归：传伤走 shared 通道不再入队，第二 tick 无二次传导
  const second = engine.step(1);
  assert.equal(
    second.events.filter((e) => e.type === 'puppet_transfer').length,
    0,
    '传伤绝不二次入队',
  );
});

test('克制⑩：分裂者濒死子球接替', () => {
  // 本体被 64 斩打死 → onEliminated 弹出末位子球改写本体（x/y/hp/速度），hp>0 免死。
  const engine = new MatchEngine({
    seats: [{ roleKey: 'sword' }, { roleKey: 'split' }],
    seed: 1,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls, saved) => {
    faceOff(balls, 20);
    balls[0].roleState.stacks = 15; // attack = 64
    balls[1].hp = 50;
    saved.entities.subOrbs.push({
      eid: 8001,
      kind: 'subOrb',
      ownerId: balls[1].id,
      x: 400,
      y: 200,
      vx: 100,
      vy: 0,
      hp: 12,
      bornTick: saved.tick,
      lifeTicks: 720,
      lockUntil: 0,
      progress: 0,
    });
  });
  const { events } = engine.step(1);
  const snap = engine.snapshot();
  assert.equal(snap.balls[1].alive, true, '濒死由子球接替，本体不消失');
  // 接替继承子球 12 血后，同 tick 内碰撞削伤 1、裂变阈值（≤75% 上限）再触发一次
  // 直接扣 2×min(9, floor(11/4))=4 → 7；位置因分离弹开不可精确断言。
  assert.equal(snap.balls[1].hp, 7, '末位子球继承本体（12 − 削伤 1 − 裂变 4）');
  assert.ok(
    events.some((e) => e.type === 'split_succeed'),
    'split_succeed 事件必须发出',
  );
  assert.ok(
    events.some((e) => e.type === 'split_divide'),
    '接替后的低血量同 tick 触发裂变（机制继续演化）',
  );
});

test('克制⑪a：狂战不屈窗口（fury）内伤害完全偏转（引擎级）', () => {
  const engine = new MatchEngine({
    seats: [{ roleKey: 'sword' }, { roleKey: 'rage' }],
    seed: 1,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls, saved) => {
    faceOff(balls, 20);
    balls[0].roleState.stacks = 5; // attack = 22
    balls[1].hp = 50;
    balls[1].furyUntil = saved.tick + 360; // 不屈窗口
  });
  const { events } = engine.step(1);
  const snap = engine.snapshot();
  assert.equal(snap.balls[1].hp, 50, '不屈窗口内血量无损');
  assert.ok(
    events.some((e) => e.type === 'invulnerable_deflect' && e.targetId === snap.balls[1].id),
    '偏转必须发事件',
  );
  // 对照：无不屈的同伤害足额入血（22 斩击 + 1 削伤 = 23）
  const engine2 = new MatchEngine({
    seats: [{ roleKey: 'sword' }, { roleKey: 'rage' }],
    seed: 1,
  });
  engine2.dispatch({ type: 'start' });
  place(engine2, (balls) => {
    faceOff(balls, 20);
    balls[0].roleState.stacks = 5;
    balls[1].hp = 50;
  });
  engine2.step(1);
  const snap2 = engine2.snapshot();
  // 22 斩 + 1 削伤足额入血（23）；狂击反打后 hp < 35% 上限触发嗜血回 3
  assert.equal(snap2.balls[1].hp, 50 - 23 + 3, '无不屈时 23 足额入血，狂击嗜血回 3');
});

test('克制⑪b：狂战不屈一生一次（首次致死锁 1 血）', () => {
  const engine = new MatchEngine({
    seats: [{ roleKey: 'sword' }, { roleKey: 'rage' }],
    seed: 1,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls) => {
    faceOff(balls, 20);
    balls[0].roleState.stacks = 15; // attack = 64
    balls[1].hp = 50;
  });
  const { events } = engine.step(1);
  let snap = engine.snapshot();
  // 64 斩 ≥ 50 血 → 不屈触发：伤害钳到 hp-1=49，本体锁 1 血 + 360 tick 无敌窗；
  // 锁 1 后狂击反打触发嗜血回 3 → 最终 hp=4
  assert.equal(snap.balls[1].hp, 4, '不屈锁 1 血后嗜血回 3');
  assert.equal(snap.balls[1].alive, true);
  const undying = events.find((e) => e.type === 'rage_undying');
  assert.ok(undying, 'rage_undying 事件必须发出');
  assert.equal(undying.hpLeft, 49, '钳制量 = hp-1（50 血留 1）');
  assert.equal(engine.exportState().balls[1].furyUntil >= engine.exportState().tick, true, '不屈窗口开启');
  // 窗口过后 1 点斩击即可致死（不屈一生一次，furyEverUsed 永久标记）
  place(engine, (balls, saved) => {
    saved.tick += 400; // 无敌窗（360）过期
    faceOff(balls, 20);
    balls[0].roleState.stacks = 15; // 首段出刀后叠层清零，重摆满层
    for (const b of balls) {
      b.touchIds = {};
      b.lockUntil = {};
    }
  });
  engine.step(1);
  snap = engine.snapshot();
  assert.equal(snap.balls[1].alive, false, '不屈一生一次，第二次致死真死');
});

test('口径：剑客撞墙叠层（onWallBounce 统一调度）', () => {
  // 风击退把剑客推上左墙 → wall_bounce 事件 + 叠层 1（等价基线撞墙 +4 前置的叠层计数）。
  const engine = new MatchEngine({
    width: 520,
    height: 520,
    seats: [{ roleKey: 'wind' }, { roleKey: 'sword' }, { roleKey: 'portal' }],
    seed: 3,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls) => {
    balls[0].x = 260;
    balls[0].y = 260;
    balls[0].vx = 0;
    balls[0].vy = 0;
    balls[0].roleState.cool = 719;
    balls[1].x = 170; // 风心左侧 → 被击退推向左墙（170 - 160 < 半径）
    balls[1].y = 260;
    balls[1].vx = 0;
    balls[1].vy = 0;
    balls[2].x = 400;
    balls[2].y = 260;
    balls[2].vx = 0;
    balls[2].vy = 0;
  });
  const { events } = engine.step(90);
  const snap = engine.snapshot();
  const bounces = events.filter(
    (e) => e.type === 'wall_bounce' && e.ballId === snap.balls[1].id,
  );
  assert.ok(bounces.length >= 1, '剑客必须撞墙');
  assert.equal(bounces[0].stacks, 1, '首次撞墙叠层 1');
  assert.equal(snap.balls[1].roleState.stacks, 1);
});

test('口径：建筑师短墙触发剑客叠层但跳过 10% 自瞄', () => {
  const engine = new MatchEngine({
    width: 520,
    height: 520,
    seats: [{ roleKey: 'builder' }, { roleKey: 'sword' }],
    seed: 1,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls, saved) => {
    const [builder, sword] = balls;
    builder.x = 100;
    builder.y = 108;
    builder.vx = 0;
    builder.vy = 0;
    sword.x = 170;
    sword.y = 108;
    sword.vx = -320; // 冲向短墙（每 tick 2.7px，约 3 tick 抵达命中带）
    sword.vy = 0;
    saved.entities.walls.push({
      eid: 9003,
      kind: 'wall',
      ownerId: builder.id,
      ownerSlotIndex: builder.slotIndex,
      born: saved.tick,
      life: 99999,
      x: 130,
      y: 108,
      axis: 'x', // 沿 x 轴法线的竖墙（命中带 y ±66+R，贴面 x ±R+6）
      hp: 3,
      lockIds: {},
    });
  });
  const { events } = engine.step(3);
  const snap = engine.snapshot();
  const bounces = events.filter(
    (e) => e.type === 'wall_bounce' && e.ballId === snap.balls[1].id && e.hitBarrier === true,
  );
  assert.ok(bounces.length >= 1, '短墙必须触发 wall_bounce（hitBarrier 标记）');
  assert.equal(snap.balls[1].roleState.stacks, 1, '短墙同样为剑客叠层');
  assert.equal(engine.exportState().entities.walls[0].hp, 2, '墙耐久被撞掉 1');
});

test('克制⑧b：镜像师同波至多 8 枚碎片且不重复命中', () => {
  // 受控驱动：手工放置镜像并让受害者贴上（<54）→ onTick 立即打碎发 8 枚同波碎片；
  // 碎片从镜像原点向 8 方向飞出，受害者恰在原点——8 枚全部命中但 glassHits 按
  // born 波次去重，同波对同一球只结算 1 次。
  const engine = new MatchEngine({
    width: 700,
    height: 520,
    seats: [
      { roleKey: 'mirror' },
      { roleKey: 'garden' },
    ],
    seed: 1,
  });
  engine.dispatch({ type: 'start' });
  place(engine, (balls, saved) => {
    const [mage, victim] = balls;
    mage.x = 200;
    mage.y = 260;
    mage.vx = 0;
    mage.vy = 0;
    victim.x = 500;
    victim.y = 260;
    victim.vx = 0;
    victim.vy = 0;
    mage.roleState.age = 700; // <720：20 tick 内不自动施法，压住①分支
    mage.roleState.mirrorEid = 9004;
    saved.entities.mirrors.push({
      eid: 9004,
      kind: 'mirror',
      ownerId: mage.id,
      ownerSlotIndex: mage.slotIndex,
      born: saved.tick,
      x: 500,
      y: 260,
      endTick: saved.tick + 9999,
    });
  });
  const { events } = engine.step(2);
  const snap = engine.snapshot();
  const shards = events.filter(
    (e) => e.type === 'damage' && e.kind === 'mirror_shard' && e.targetId === snap.balls[1].id,
  );
  assert.ok(
    events.some((e) => e.type === 'mirror_shatter' && e.shardCount === 8),
    '打碎镜像发 8 枚碎片',
  );
  assert.equal(shards.length, 1, '同波 8 碎片去重后对受害者只结算 1 次');
  assert.equal(snap.balls[1].hp, snap.balls[1].maxHp - 7, '碎片伤害 7 恰扣一次');
});
