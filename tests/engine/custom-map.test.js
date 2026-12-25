// 自制地图：数据校验、斜放障碍、传送门、可开打检查与随机地图耐久。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { BALL_RADIUS } from '../../src/config/constants.js';
import { TERRAIN_LIMITS, resolveArena, validateCustomMap } from '../../src/config/custom-map.js';
import { SHAPE_CATALOG, shapePoints } from '../../src/config/shapes.js';
import { createRng } from '../../src/engine/rng.js';
import { edgesOf, isInside } from '../../src/engine/rules/arena.js';
import { ROLE_KEYS, assertFiniteEnd, runToFinish } from './support/soak.js';

function customMap({ shape = 'rect', width = 1000, height = 520, corners, terrain = [] } = {}) {
  return { name: '测试', shape, width, height, corners: corners ?? (shape === 'circle' ? [] : shapePoints(shape, width, height)), terrain };
}

/** 两颗球指定站位与速度；第二颗停在角落。 */
function duel(map, placed, seed = 1) {
  const { width, height } = map;
  const engine = new MatchEngine({ seed, width, height, customMap: map, seats: [{ roleKey: 'time' }, { roleKey: 'rock' }] });
  engine.dispatch({ type: 'start' });
  const saved = engine.exportState();
  Object.assign(saved.balls[0], placed);
  Object.assign(saved.balls[1], { x: width - 60, y: height - 60, vx: 0, vy: 0 });
  engine.importState(saved);
  return engine;
}

test('校验拒绝自相交、出界、过大或数量过多的数据，引擎同样拒绝', () => {
  assert.deepEqual(validateCustomMap(customMap()), []);
  const crossed = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 0, y: 520 }, { x: 1000, y: 520 }];
  const pillar = { kind: 'pillar', x: 500, y: 260, r: 40 };
  const invalid = [
    null,
    customMap({ width: 1005 }),
    customMap({ corners: crossed }),
    { ...customMap(), shape: 'star' },
    { ...customMap(), name: '' },
    { ...customMap(), shape: 'free', corners: [] },
    customMap({ terrain: [{ ...pillar, r: 999 }] }),
    customMap({ terrain: [{ ...pillar, x: -80 }] }),
    customMap({ terrain: [{ ...pillar, kind: 'moon' }] }),
    customMap({ terrain: [{ kind: 'wall', x: 500, y: 260, halfX: 80, halfY: 10 }] }),
    customMap({ terrain: Array(41).fill(pillar) }),
  ];
  for (const map of invalid) assert.ok(validateCustomMap(map).length, JSON.stringify(map)?.slice(0, 80));
  assert.throws(() => new MatchEngine({ customMap: invalid[2] }), /customMap/);
  assert.throws(() => new MatchEngine({ width: 800, height: 520, customMap: customMap() }), /arena size/);
  const command = { type: 'configure', width: 1000, height: 520, seats: [{ roleKey: 'sword' }, { roleKey: 'time' }] };
  assert.throws(() => new MatchEngine().dispatch({ ...command, customMap: invalid[6] }), /customMap/);
});

test('快照带上自制地图并与外部对象脱钩；重开保留，换回自带地图后清空', () => {
  const map = customMap({ shape: 'pentagon', height: 700, terrain: [{ kind: 'ice', x: 500, y: 300, r: 100 }] });
  const seats = [{ roleKey: 'sword' }, { roleKey: 'time' }];
  const engine = new MatchEngine();
  engine.dispatch({ type: 'configure', width: 1000, height: 700, seats, customMap: map });
  const original = structuredClone(map);
  map.terrain[0].x = 0;
  for (const snapshot of [engine.snapshot(), engine.dispatch({ type: 'reset' }).snapshot]) {
    assert.equal(snapshot.mapKey, 'custom');
    assert.deepEqual(snapshot.customMap, original);
  }
  const { snapshot } = engine.dispatch({ type: 'configure', width: 1000, height: 520, seats, mapKey: 'ice' });
  assert.deepEqual([snapshot.mapKey, snapshot.customMap], ['ice', null]);
});

test('拉动过角的矩形按斜边处理，没拉动时与普通矩形一样没有斜边', () => {
  assert.deepEqual(resolveArena({ customMap: customMap(), width: 1000, height: 520 }).outline, []);
  const corners = [{ x: 200, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 520 }, { x: 0, y: 520 }];
  assert.equal(resolveArena({ customMap: customMap({ corners }), width: 1000, height: 520 }).outline.length, 4);
});

test('斜放的断墙按自身朝向反弹', () => {
  const map = customMap({ terrain: [{ kind: 'wall', x: 500, y: 260, halfX: 150, halfY: 10, angle: 45 }] });
  const { snapshot, events } = duel(map, { x: 420, y: 260, vx: 320, vy: 0 }).step(30);
  const bounce = events.find((e) => e.type === 'wall_bounce' && e.roleKey === 'time');
  assert.ok(Math.abs(bounce.normalX + Math.SQRT1_2) < 1e-6 && Math.abs(bounce.normalY - Math.SQRT1_2) < 1e-6);
  assert.ok(snapshot.balls[0].vy > 300 && Math.abs(snapshot.balls[0].vx) < 1);
});

test('斜放的传送带朝自身方向输送', () => {
  const map = customMap({ terrain: [{ kind: 'belt', x: 300, y: 260, halfX: 140, halfY: 45, angle: 90 }] });
  const [ball] = duel(map, { x: 300, y: 200, vx: 0, vy: 0 }).step(60).snapshot.balls;
  assert.ok(Math.abs(ball.x - 300) < 1e-6);
  assert.ok(Math.abs(ball.y - 255) < 1);
});

test('传送门：随机从其他门出来，速度不变，走出门外才会再次触发，虚化时不触发', () => {
  const gate = (x, y) => ({ kind: 'portal', x, y, r: 36 });
  const map = customMap({ terrain: [gate(300, 260), gate(700, 120), gate(700, 400)] });
  const exits = new Set();
  for (let seed = 1; seed <= 20; seed++) {
    const { snapshot, events } = duel(map, { x: 262, y: 260, vx: 320, vy: 0 }, seed).step(10);
    const warps = events.filter((e) => e.type === 'terrain_warp');
    assert.equal(warps.length, 1);
    exits.add(warps[0].toY);
    assert.equal(snapshot.balls[0].vx, 320);
  }
  assert.deepEqual([...exits].sort(), [120, 400]);
  const phased = duel(map, { x: 262, y: 260, vx: 320, vy: 0, phaseUntil: 200 }).step(10);
  assert.ok(!phased.events.some((e) => e.type === 'terrain_warp'));
});

test('开打检查：单个传送门、放不下 8 球、封死的角落都会指出；用传送门连通的隔间可以', () => {
  const wall = { kind: 'wall', x: 500, y: 260, halfX: 270, halfY: 20, angle: 90 };
  const gate = (x) => ({ kind: 'portal', x, y: 260, r: 36 });
  assert.equal(MatchEngine.inspectMap(customMap()), null);
  assert.match(MatchEngine.inspectMap(customMap({ terrain: [gate(200)] })).message, /至少要放两个/);
  assert.match(MatchEngine.inspectMap(customMap({ width: 350, height: 350, terrain: [{ kind: 'pillar', x: 175, y: 175, r: 120 }] })).message, /空地太小/);
  const sealed = MatchEngine.inspectMap(customMap({ terrain: [wall] }));
  assert.match(sealed.message, /围死/);
  assert.ok(sealed.x > 0 && sealed.y > 0);
  assert.equal(MatchEngine.inspectMap(customMap({ terrain: [wall, gate(200), gate(800)] })), null);
});

/** 随机拼一张能开打的地图。 */
function randomMap(rng) {
  const between = (min, max) => min + rng.next() * (max - min);
  for (;;) {
    const { key: shape } = SHAPE_CATALOG[Math.floor(rng.next() * SHAPE_CATALOG.length)];
    const width = Math.round(between(60, 120)) * 10;
    const height = Math.round(between(55, 90)) * 10;
    const kinds = Object.keys(TERRAIN_LIMITS);
    const terrain = Array.from({ length: 3 + Math.floor(rng.next() * 9) }, () => {
      const kind = kinds[Math.floor(rng.next() * kinds.length)];
      const sizes = Object.entries(TERRAIN_LIMITS[kind]).map(([field, [min, , initial]]) => [field, between(min, initial * 1.6)]);
      const item = { kind, x: between(0, width), y: between(0, height), ...Object.fromEntries(sizes) };
      return item.r ? item : { ...item, angle: between(0, 360) };
    });
    const map = customMap({ shape, width, height, terrain });
    if (!validateCustomMap(map).length && !MatchEngine.inspectMap(map)) return map;
  }
}

test('随机拼出的地图：8 球出生在空地上，对局能打完，球不出界、不卡进障碍', () => {
  const rng = createRng(2025);
  for (let round = 0; round < 14; round++) {
    const map = randomMap(rng);
    const { width, height } = map;
    const seats = Array.from({ length: 8 }, (_, i) => ({ roleKey: ROLE_KEYS[(round * 3 + i * 5) % ROLE_KEYS.length] }));
    const engine = new MatchEngine({ seed: round + 1, width, height, customMap: map, items: true, seats });
    const { outline } = resolveArena({ customMap: map, width, height });
    const edges = edgesOf(outline);
    const { balls } = engine.snapshot();
    balls.forEach((a, i) => {
      assert.ok(isInside(edges, a.x, a.y, BALL_RADIUS - 1), `#${round} 出生在场外`);
      for (const b of balls.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 2 * BALL_RADIUS, `#${round} 出生重叠`);
    });
    engine.dispatch({ type: 'start' });
    const end = runToFinish(engine);
    assertFiniteEnd(end, `自制地图 #${round} ${map.shape}`);
    for (const ball of end.balls) assert.ok(isInside(edges, ball.x, ball.y, -1), `#${round} ${ball.roleKey} 出界`);
  }
});
