// 地图地形与随机道具：布局约束、反弹、地面效果、道具效果与存档续跑。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { BALL_RADIUS } from '../../src/config/constants.js';
import { ITEM_CATALOG } from '../../src/config/items.js';
import { MAP_CATALOG, resolveTerrain } from '../../src/config/maps.js';
import { assertFiniteEnd, runToFinish } from './support/soak.js';

const SIZES = [[1000, 520], [520, 1000], [350, 350], [1500, 350], [350, 1500], [1500, 1500]];
const SOLIDS = new Set(['pillar', 'wall', 'bumper']);
const extent = (item) => ({ x: item.halfX ?? item.r, y: item.halfY ?? item.r });

/** 两块障碍之间的净距；圆形按外接圆计算。 */
function clearance(a, b) {
  const ea = extent(a);
  const eb = extent(b);
  if (a.r && b.r) return Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
  return Math.hypot(
    Math.max(0, Math.abs(a.x - b.x) - ea.x - eb.x),
    Math.max(0, Math.abs(a.y - b.y) - ea.y - eb.y),
  );
}

/** 两颗静止的木桩级角色，可直接改写状态的对局。 */
function duel(options, balls = [], extra = {}) {
  const engine = new MatchEngine({ seed: 3, seats: [{ roleKey: 'shield' }, { roleKey: 'time' }], ...options });
  engine.dispatch({ type: 'start' });
  const saved = engine.exportState();
  saved.balls.forEach((ball, i) => Object.assign(ball, { x: 60, y: 460, vx: 0, vy: 0 }, i && { x: 940 }, balls[i]));
  Object.assign(saved, extra);
  engine.importState(saved);
  return engine;
}

test('每张地图在任何场地尺寸下，障碍之间和障碍与边界之间都容得下一颗球', () => {
  for (const map of MAP_CATALOG) {
    for (const [width, height] of SIZES) {
      const solids = resolveTerrain(map.key, width, height).filter((item) => SOLIDS.has(item.kind));
      solids.forEach((item, i) => {
        const label = `${map.key} ${width}x${height} #${i}`;
        const { x, y } = extent(item);
        const edge = Math.min(item.x - x, width - item.x - x, item.y - y, height - item.y - y);
        assert.ok(edge > 2 * BALL_RADIUS, `${label} 离边界只有 ${edge}`);
        for (const other of solids.slice(i + 1)) {
          assert.ok(clearance(item, other) > 2 * BALL_RADIUS, `${label} 与另一障碍太近`);
        }
      });
    }
  }
});

test('8 球在每张地图上出生都不与障碍重叠，并能正常打完', () => {
  const roles = ['sword', 'rock', 'ghost', 'hunter', 'builder', 'gladiator', 'angler', 'mimic'];
  MAP_CATALOG.forEach((map, i) => {
    const [width, height] = SIZES[i % 5];
    const engine = new MatchEngine({
      seed: i + 1, width, height, mapKey: map.key, items: true, seats: roles.map((roleKey) => ({ roleKey })),
    });
    const { balls } = engine.snapshot();
    for (const item of resolveTerrain(map.key, width, height).filter((t) => SOLIDS.has(t.kind))) {
      for (const ball of balls) {
        assert.ok(clearance(item, { x: ball.x, y: ball.y, r: BALL_RADIUS }) > -1e-6, `${map.key} 出生在障碍里`);
      }
    }
    engine.dispatch({ type: 'start' });
    assertFiniteEnd(runToFinish(engine), map.key);
  });
});

test('石柱反弹算一次撞墙，壁垒因此获得护盾', () => {
  const engine = duel({ mapKey: 'pillars' }, [{ x: 400, y: 260, vx: 320 }]);
  const { snapshot, events } = engine.step(40);
  const bounces = events.filter((e) => e.type === 'wall_bounce' && e.ballId === snapshot.balls[0].id);
  assert.equal(bounces.length, 1);
  assert.equal(bounces[0].normalX, -1);
  assert.ok(snapshot.balls[0].vx < 0);
  assert.equal(snapshot.balls[0].shield, 2);
});

test('弹簧柱加速弹飞，方向随种子变化', () => {
  const launch = (seed) => {
    const { snapshot } = duel({ mapKey: 'pinball', seed }, [{ x: 400, y: 135.2, vx: 320 }]).step(30);
    return snapshot.balls[0];
  };
  const [a, b] = [launch(3), launch(4)];
  assert.ok(Math.abs(Math.hypot(a.vx, a.vy) - 480) < 1e-6);
  assert.notEqual(a.vy, b.vy);
});

test('冰面加速、泥潭减速、传送带推动、熔岩灼伤', () => {
  const travelled = (mapKey, x, y) => duel({ mapKey }, [{ x, y, vx: 120 }]).step(30).snapshot.balls[0].x - x;
  const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≠ ${expected}`);
  close(travelled('classic', 200, 260), 30);
  close(travelled('ice', 200, 260), 39);
  close(travelled('swamp', 200, 180), 18);
  close(travelled('factory', 300, 104), 57.5);
  close(travelled('factory', 300, 416), 2.5);

  const inLava = duel({ mapKey: 'volcano' }, [{ x: 500, y: 260 }]).step(120);
  const burns = inLava.events.filter((e) => e.kind === 'terrain_lava');
  assert.deepEqual(burns.map((e) => e.amount), [3, 3], '一秒灼伤两次');
  const diving = duel({ mapKey: 'volcano' }, [{ x: 500, y: 260, phaseUntil: 200 }]).step(120);
  assert.ok(!diving.events.some((e) => e.kind === 'terrain_lava'), '虚化时不受灼伤');
});

test('道具默认关闭；开启后刷新，碰不到就过期消失', () => {
  const count = (items) => duel({ items }).step(400).snapshot.entities.pickups.length;
  assert.equal(count(false), 0);
  assert.equal(count(true), 1);

  const engine = duel({ items: true }, [], { nextItemTick: 100000 });
  const saved = engine.exportState();
  saved.entities.pickups = [{ eid: 900, ownerId: null, ownerSlotIndex: 0, born: saved.tick, life: 1200, kind: 'heal', x: 500, y: 100 }];
  engine.importState(saved);
  assert.equal(engine.step(1199).snapshot.entities.pickups.length, 1);
  assert.equal(engine.step(1).snapshot.entities.pickups.length, 0);
});

/** 让时间旅者（席位 1）捡起指定道具，返回引擎与捡起后的快照。 */
function pickUp(kind, ball = {}) {
  const engine = duel({ items: true }, [{}, { x: 700, y: 100, ...ball }], { nextItemTick: 100000 });
  const saved = engine.exportState();
  saved.entities.pickups = [{ eid: 900, ownerId: null, ownerSlotIndex: 0, born: saved.tick, life: 1200, kind, x: 700, y: 100 }];
  engine.importState(saved);
  const { snapshot, events } = engine.step(1);
  assert.equal(events.filter((e) => e.type === 'item_pickup' && e.item === kind).length, 1);
  assert.equal(snapshot.entities.pickups.length, 0);
  return { engine, ball: snapshot.balls[1] };
}

test('五种道具各自生效', () => {
  assert.equal(pickUp('heal', { hp: 40 }).ball.hp, 52);
  assert.equal(pickUp('shield').ball.shield, 8);
  assert.equal(pickUp('star').ball.status.invulnerableTicks, 240);
  assert.equal(pickUp('power').ball.status.powerTicks, 720);

  const { engine, ball } = pickUp('haste');
  assert.equal(ball.status.hasteTicks, 720);
  const before = ball.telemetry.rewindTicksRemaining;
  const after = engine.step(100).snapshot.balls[1].telemetry.rewindTicksRemaining;
  assert.equal(before - after, 200, '冷却以两倍速度推进');
});

test('强攻让技能伤害提高 30%，到期恢复', () => {
  const bite = (powerUntil) => {
    const engine = MatchEngine.createScenarioEngine('angler:1', { seed: 102 });
    const saved = engine.exportState();
    saved.balls[0].powerUntil = powerUntil;
    engine.importState(saved);
    return engine.step(100).events.find((e) => e.kind === 'angler_yank' && e.type === 'damage').amount;
  };
  assert.equal(bite(600), 17);
  assert.equal(bite(0), 13);
});

test('同种子可复现，存档往返后地图与道具继续一致', () => {
  const options = { seed: 77, mapKey: 'chaos', items: true, seats: ['wind', 'magnet', 'charm', 'frost'].map((roleKey) => ({ roleKey })) };
  const [a, b] = [new MatchEngine(options), new MatchEngine(options)];
  for (const engine of [a, b]) {
    engine.dispatch({ type: 'start' });
    engine.step(700);
  }
  const saved = JSON.parse(JSON.stringify(a.exportState()));
  const restored = new MatchEngine({ seats: options.seats });
  restored.importState(saved);
  a.importState(saved);
  assert.deepEqual(a.step(900).snapshot, b.step(900).snapshot);
  assert.deepEqual(restored.step(900).snapshot, b.snapshot());
  assert.equal(b.snapshot().mapKey, 'chaos');
});

test('configure 校验地图与道具；技能演示始终使用空场', () => {
  const engine = new MatchEngine({ mapKey: 'volcano', items: true });
  const base = { type: 'configure', width: 1000, height: 520, seats: [{ roleKey: 'sword' }, { roleKey: 'time' }] };
  assert.throws(() => engine.dispatch({ ...base, mapKey: 'moon' }), /mapKey/);
  assert.throws(() => engine.dispatch({ ...base, items: 'yes' }), /items/);
  assert.throws(() => new MatchEngine({ mapKey: 'moon' }), /mapKey/);
  assert.equal(engine.dispatch({ type: 'reset' }).snapshot.mapKey, 'volcano', '重新开始保留地图');
  assert.equal(engine.dispatch({ ...base, mapKey: 'ice' }).snapshot.mapKey, 'ice');
  assert.equal(engine.dispatch(base).snapshot.mapKey, 'classic');
  engine.dispatch({ ...base, mapKey: 'ice', items: true });
  assert.equal(engine.dispatch({ type: 'loadScenario', scenarioId: 'angler:0' }).snapshot.mapKey, 'classic');
  assert.equal(ITEM_CATALOG.length, 5);
});
