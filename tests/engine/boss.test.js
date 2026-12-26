import test from 'node:test';
import assert from 'node:assert/strict';

import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { BOSS_BY_KEY } from '../../src/config/bosses.js';
import { ROLE_CATALOG } from '../../src/config/catalog.js';
import { createConfigureCommand, validateCommand } from '../../src/protocol/commands.js';

const ARENA = { width: 1000, height: 520 };

function challenge(roleKeys, seed = 3, options = {}) {
  const engine = new MatchEngine({ ...ARENA, seats: roleKeys.map((roleKey) => ({ roleKey })), boss: 'volcano', seed, ...options });
  engine.dispatch({ type: 'start' });
  return engine;
}

function edit(engine, setup) {
  const saved = engine.exportState();
  setup(saved);
  engine.importState(saved);
}

const bossIn = ({ balls }) => balls.find((ball) => ball.roleKey === 'volcano');
const cratersIn = ({ balls }) => balls.filter((ball) => ball.alive && ball.roleKey === 'crater');
const lavaOf = ({ entities }, kind) => entities.lava.filter((record) => record.kind === kind);
const actions = ({ events }, action) => events.filter((e) => e.type === 'volcano_erupt' && e.action === action);
const damages = ({ events }, kind) => events.filter((e) => e.type === 'damage' && e.kind === kind);

/** 把火山停住：不喷发、不推流，只留测试摆好的东西。 */
function silence(ball) {
  Object.assign(ball.roleState, { age: -99999, streamIn: 99999, quakeIn: 99999 });
}

test('BOSS 战：1～8 人同队，火山生命按人数增加，出生时不与任何球重叠', () => {
  for (let size = 1; size <= 8; size++) {
    const { balls } = challenge(ROLE_CATALOG.slice(0, size).map(({ key }) => key), size).snapshot();
    const boss = balls.at(-1);
    assert.equal(boss.roleKey, 'volcano');
    assert.equal(boss.maxHp, BOSS_BY_KEY.volcano.hpPerSeat * size);
    assert.equal(new Set(balls.slice(0, -1).map((ball) => ball.factionId)).size, 1);
    for (const ball of balls.slice(0, -1)) {
      assert.ok(Math.hypot(ball.x - boss.x, ball.y - boss.y) > ball.radius + boss.radius);
    }
  }
});

test('BOSS 命令：人数下限为 1，未知 BOSS 和车轮战组合都被拒绝', () => {
  const seats = [{ roleKey: 'sword' }];
  assert.deepEqual(validateCommand(createConfigureCommand({ ...ARENA, seats, boss: 'volcano' })), []);
  for (const options of [{}, { boss: 'nobody' }, { boss: 'volcano', relay: true }]) {
    assert.notDeepEqual(validateCommand(createConfigureCommand({ ...ARENA, seats, ...options })), []);
  }
  assert.throws(() => challenge(['sword'], 1, { boss: 'nobody' }));
});

test('火山几乎不动：挨打、被牵引和换位都带不走它', () => {
  const engine = challenge(['gravity', 'magnet', 'gladiator', 'origami', 'wind', 'mirror']);
  const start = bossIn(engine.snapshot());
  for (let i = 0; i < 20; i++) {
    const now = bossIn(engine.step(240).snapshot);
    assert.ok(Math.hypot(now.x - start.x, now.y - start.y) < 30);
  }
});

test('关闭友伤：队友相撞只弹开，任何技能都伤不到队友', () => {
  for (let seed = 0; seed < 14; seed++) {
    const roles = Array.from({ length: 8 }, (_, i) => ROLE_CATALOG[(seed * 4 + i * 7) % ROLE_CATALOG.length].key);
    const engine = challenge(roles, seed + 1);
    const factions = () => new Map(engine.snapshot().balls.map((ball) => [ball.id, ball.factionId]));
    for (let i = 0; i < 25; i++) {
      const { events } = engine.step(120);
      const factionOf = factions();
      for (const e of events) {
        if (e.type === 'damage' && e.sourceId != null && e.sourceId !== e.targetId) {
          assert.notEqual(factionOf.get(e.sourceId), factionOf.get(e.targetId), `${roles} ${e.kind}`);
        }
        if (e.type === 'collision_chip' && e.damage > 0) assert.notEqual(factionOf.get(e.aId), factionOf.get(e.bId));
      }
    }
  }
});

test('熔岩弹：砸中扣血，落地留下 4 秒岩浆灼烧，再冷却成岩壳', () => {
  const engine = challenge(['sword']);
  let bombs = [];
  while (!bombs.length) bombs = lavaOf(engine.step(1).snapshot, 'bomb');
  const [bomb] = bombs;
  edit(engine, ({ balls, entities }) => {
    silence(balls[1]);
    entities.lava = entities.lava.filter(({ eid }) => eid === bomb.eid);
    Object.assign(entities.lava[0], { x: 120, y: 120 });
    balls[0].stasisUntil = 99999;
    Object.assign(balls[0], { x: 130, y: 120, vx: 0, vy: 0, shield: 0 });
  });
  const landed = engine.step(110);
  assert.equal(damages(landed, 'volcano_bomb')[0].amount, 8);
  assert.equal(lavaOf(landed.snapshot, 'pool').length, 1);
  const burning = engine.step(470);
  assert.ok(damages(burning, 'volcano_lava').length >= 7);
  assert.equal(lavaOf(burning.snapshot, 'pool').length, 1);
  const cooled = engine.step(20);
  assert.equal(lavaOf(cooled.snapshot, 'pool').length, 0);
  assert.equal(lavaOf(cooled.snapshot, 'crust').length, 1);
});

test('熔岩流：平推到场边，沿途留下 4 秒长条岩浆后变成岩壳', () => {
  const engine = challenge(['sword']);
  edit(engine, ({ balls }) => {
    silence(balls[1]);
    Object.assign(balls[1].roleState, { streamIn: 1, streamAngle: 0 });
    Object.assign(balls[0], { x: 60, y: 60, vx: 0, vy: 0, stasisUntil: 99999 });
  });
  const reached = engine.step(240);
  const [stream] = lavaOf(reached.snapshot, 'stream');
  const boss = bossIn(reached.snapshot);
  assert.ok(Math.abs(stream.halfX * 2 - (ARENA.width - boss.x)) < 20);
  assert.equal(stream.flowing, false);
  const [crust] = lavaOf(engine.step(480).snapshot, 'crust');
  assert.ok(crust.halfX > 100 && crust.halfY < stream.halfY);
});

test('岩壳：小球会被弹开，撞第 3 次时碎掉', () => {
  const engine = challenge(['shield']);
  edit(engine, ({ balls, entities }) => {
    silence(balls[1]);
    entities.lava.push({ eid: 9001, collection: 'lava', kind: 'crust', ownerId: balls[1].id, ownerSlotIndex: 1, scale: 1, x: 150, y: 260, r: 34, hits: 0, born: 0, life: Number.MAX_SAFE_INTEGER });
  });
  const ram = () => {
    edit(engine, ({ balls }) => Object.assign(balls[0], { x: 60, y: 260, vx: 320, vy: 0, solidLockUntil: 0 }));
    return engine.step(30);
  };
  const first = ram();
  assert.equal(actions(first, 'crack').length, 1);
  assert.ok(first.snapshot.balls[0].x < 150, '被弹回来');
  assert.equal(actions(ram(), 'crack').length, 1);
  const last = ram();
  assert.equal(actions(last, 'crumble').length, 1);
  assert.equal(lavaOf(last.snapshot, 'crust').length, 0);
});

test('第二阶段：低于 35% 生命升起 3 座小火山，伤害与范围为本体的 30%', () => {
  const engine = challenge(['shield', 'snow']);
  edit(engine, ({ balls }) => { bossIn({ balls }).hp = Math.ceil(bossIn({ balls }).maxHp * 0.35); });
  assert.equal(cratersIn(engine.step(1).snapshot).length, 0);
  edit(engine, ({ balls }) => { bossIn({ balls }).hp -= 1; });
  const awakened = engine.step(1);
  assert.equal(cratersIn(awakened.snapshot).length, 3);
  assert.equal(actions(awakened, 'awaken').length, 1);
  const { snapshot } = engine.step(200);
  const radiusBy = (ids) => lavaOf(snapshot, 'bomb').concat(lavaOf(snapshot, 'pool')).find((record) => ids.includes(record.ownerId)).r;
  const craterIds = cratersIn(snapshot).map(({ id }) => id);
  assert.ok(Math.abs(radiusBy(craterIds) - 46 * 0.3) < 1e-9);
});

test('地脉地震：连线上的球被震飞，落在起飞点附近，空中不受伤', () => {
  const engine = challenge(['shield']);
  edit(engine, ({ balls }) => { bossIn({ balls }).hp = 40; });
  engine.step(1);
  let start;
  edit(engine, ({ balls }) => {
    const [ball, boss, crater] = balls;
    for (const other of balls.slice(1)) silence(other);
    boss.roleState.quakeIn = 1;
    start = { x: (boss.x + crater.x) / 2, y: (boss.y + crater.y) / 2 };
    Object.assign(ball, start, { vx: 0, vy: 0 });
  });
  const quake = engine.step(1);
  assert.equal(actions(quake, 'quake').length, 1);
  assert.ok(quake.snapshot.balls[0].status.airborneTicks > 0);
  const flight = engine.step(94);
  assert.equal(flight.events.filter((e) => e.type === 'damage' && e.targetId === 1).length, 0);
  const landed = engine.step(2).snapshot.balls[0];
  assert.equal(landed.status.airborneTicks, 0);
  const travelled = Math.hypot(landed.x - start.x, landed.y - start.y);
  assert.ok(travelled <= 180, `落点离起飞点 ${travelled}`);
});

test('打倒火山即获胜，小火山一起熄灭；存档读回后走势一致', () => {
  const engine = challenge(['sword', 'rock', 'snow']);
  edit(engine, ({ balls }) => { bossIn({ balls }).hp = 100; });
  engine.step(300);
  const copy = challenge(['sword', 'rock', 'snow']);
  copy.importState(engine.exportState());
  assert.deepEqual(copy.step(600), engine.step(600));

  edit(engine, ({ balls }) => {
    const [ball] = balls;
    const boss = bossIn({ balls });
    boss.hp = 1;
    Object.assign(ball, { alive: true, hp: 50, phaseUntil: 0, airborne: null, x: boss.x - boss.radius - 20, y: boss.y, lockUntil: {}, touchIds: {} });
  });
  const { snapshot } = engine.step(4);
  assert.equal(snapshot.mode, 'ended');
  assert.equal(snapshot.winnerFactionId, 'squad');
  assert.equal(cratersIn(snapshot).length, 0);
});

test('队友相撞也会通知画面，但不扣血', () => {
  const engine = challenge(['snow', 'cat']);
  edit(engine, ({ balls }) => {
    silence(balls[2]);
    Object.assign(balls[0], { x: 80, y: 80, vx: 300, vy: 0 });
    Object.assign(balls[1], { x: 135, y: 80, vx: -300, vy: 0 });
  });
  const bumps = engine.step(3).events.filter((e) => e.type === 'collision_chip');
  assert.deepEqual(bumps.map((e) => [e.aId, e.bId, e.damage]), [[1, 2, 0]]);
});
