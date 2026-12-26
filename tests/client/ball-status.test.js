import test from 'node:test';
import assert from 'node:assert/strict';

import { listBuffs } from '../../src/client/ui/ball-status.js';
import { HudView } from '../../src/client/ui/hud.js';
import { ClientVfxStore } from '../../src/client/vfx/store.js';
import { AudioConsumer } from '../../src/client/audio/consumer.js';
import { ROLE_CATALOG } from '../../src/config/catalog.js';
import { MatchEngine } from '../../src/engine/MatchEngine.js';

const textsOf = (ball) => listBuffs(ball).map(({ text }) => text);

function duel(roleKeys, setup = () => {}, seed = 3) {
  const engine = new MatchEngine({ width: 1000, height: 520, seats: roleKeys.map((roleKey) => ({ roleKey })), seed });
  engine.dispatch({ type: 'start' });
  const saved = engine.exportState();
  setup(saved.balls);
  engine.importState(saved);
  return engine;
}

test('状态标签：护盾数、无敌与各种增减益都带剩余秒数，倒下后清空', () => {
  const [ball] = duel(['shield', 'time'], ([me]) => {
    Object.assign(me, { shield: 7, furyUntil: 240, hasteUntil: 600, powerUntil: 60, slowUntil: 6, chill: 2, chillUntil: 999 });
  }).snapshot().balls;
  assert.deepEqual(textsOf(ball), ['护盾 7', '无敌 2.0', '疾速 5.0', '强攻 0.5', '减速', '寒气 2/3']);
  assert.deepEqual(textsOf({ ...ball, alive: false }), []);
});

test('模仿者：每个能模仿的角色都给出合法的技能读数，血量卡按该角色显示', () => {
  const hud = new HudView({ root: {} });
  const seen = new Set();
  for (const { key } of ROLE_CATALOG) {
    if (key === 'mimic') continue;
    const engine = duel(['mimic', key], ([me, foe]) => {
      Object.assign(me, { x: 300, y: 260, vx: 300, vy: 0 });
      Object.assign(foe, { x: 356, y: 260, vx: -300, vy: 0 });
    });
    const [me] = engine.step(6).snapshot.balls;
    if (!me.telemetry.copiedKey) continue;
    const { copiedKey, copied } = me.telemetry;
    seen.add(copiedKey);
    assert.equal(copied.kind, copiedKey);
    assert.equal(hud.formatStatus(me), hud.registry.formatTelemetry(copiedKey, copied));
    assert.match(textsOf(me)[0], /^模仿·.+ 1\d\.\d$/);
    assert.ok(textsOf(me).includes('护盾 3') || me.shield !== 3);
  }
  assert.ok(seen.size > 40, `只覆盖了 ${seen.size} 个角色`);
});

test('小球相撞：两颗球都被压扁并弹回，接触点有冲击波，还有撞击声', () => {
  const engine = duel(['snow', 'time'], ([a, b]) => {
    Object.assign(a, { x: 300, y: 260, vx: 300, vy: 0 });
    Object.assign(b, { x: 356, y: 260, vx: -300, vy: 0 });
  });
  const { events, snapshot } = engine.step(3);
  const bump = events.find((e) => e.type === 'collision_chip');
  const vfx = new ClientVfxStore();
  vfx.consume([bump], snapshot);
  assert.equal(vfx.clashes.length, 1);
  assert.ok(vfx.getBump(bump.aId) && vfx.getBump(bump.bId));
  vfx.tick(0.4);
  assert.equal(vfx.clashes.length, 0);
  assert.equal(vfx.getBump(bump.aId), null);

  const audio = new AudioConsumer();
  const notes = [];
  audio._ac = {};
  audio.note = (...note) => notes.push(note);
  audio.consume([bump], snapshot);
  assert.equal(notes.length, 2);
});
