// 非矩形场地：轮廓与斜边反弹、出生点、障碍净距、技能弹体不出界。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { BALL_RADIUS } from '../../src/config/constants.js';
import {
  MAP_BY_KEY, MAP_CATALOG, SHAPED_SIZE_MIN, resolveOutline, resolveTerrain, shapedArenaSize,
} from '../../src/config/maps.js';
import { bounceInside, edgesOf, isInside, keepInside, wrapAcross } from '../../src/engine/rules/arena.js';
import { traceReflectedRay } from '../../src/engine/roles/lux.js';
import { assertFiniteEnd } from './support/soak.js';

const SHAPED = MAP_CATALOG.filter((map) => map.shape);
const edgesFor = (map, { width, height }) => edgesOf(resolveOutline(map.key, width, height));

function createMatch(map, size, roles, seed = 1) {
  const engine = new MatchEngine({ ...size, seed, mapKey: map.key, items: true, seats: roles.map((roleKey) => ({ roleKey })) });
  engine.dispatch({ type: 'start' });
  return engine;
}

test('轮廓是凸的、中心在场内；矩形地图没有斜边', () => {
  assert.deepEqual(resolveOutline('classic', 1000, 520), []);
  for (const map of SHAPED) {
    const size = shapedArenaSize(map, 1000);
    assert.equal(size.height % 10, 0);
    const edges = edgesFor(map, size);
    assert.ok(isInside(edges, size.width / 2, size.height / 2, 100), map.key);
    for (const point of resolveOutline(map.key, size.width, size.height)) {
      assert.ok(isInside(edges, point.x, point.y), `${map.key} 轮廓不是凸的`);
    }
  }
});

test('越界的点被推回场内并按斜边镜面反弹，尖角处同样有效', () => {
  const edges = edgesFor(MAP_BY_KEY.diamond, { width: 800, height: 800 });
  const body = { x: 650, y: 180, vx: 100, vy: 0 };
  const contact = bounceInside(edges, body, BALL_RADIUS);
  assert.ok(Math.abs(contact.normalX + Math.SQRT1_2) < 1e-9 && Math.abs(contact.normalY - Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(body.vx) < 1e-9 && Math.abs(body.vy - 100) < 1e-9);
  assert.ok(isInside(edges, body.x, body.y, BALL_RADIUS));
  assert.equal(bounceInside(edges, body, BALL_RADIUS), null, '已在场内时不再反弹');

  const triangle = edgesFor(MAP_BY_KEY.triangle, { width: 1000, height: 870 });
  for (const corner of [{ x: 500, y: 0 }, { x: 0, y: 870 }, { x: 1000, y: 870 }]) {
    keepInside(triangle, corner, BALL_RADIUS);
    assert.ok(isInside(triangle, corner.x, corner.y, BALL_RADIUS - 1));
  }
});

test('最小尺寸下 8 颗球出生不重叠、不出界，障碍与斜边之间容得下一颗球', () => {
  const roles = ['sword', 'rock', 'ghost', 'hunter', 'builder', 'gladiator', 'angler', 'mimic'];
  for (const map of SHAPED) {
    const size = shapedArenaSize(map, SHAPED_SIZE_MIN);
    const edges = edgesFor(map, size);
    for (const { x, y, r } of resolveTerrain(map.key, size.width, size.height).filter((item) => item.kind !== 'ice')) {
      assert.ok(isInside(edges, x, y, r + 2 * BALL_RADIUS), `${map.key} 障碍离边太近`);
    }
    for (let seed = 1; seed <= 60; seed++) {
      const { balls } = createMatch(map, size, roles, seed).snapshot();
      balls.forEach((a, i) => {
        assert.ok(isInside(edges, a.x, a.y, BALL_RADIUS), `${map.key} 出生在场外`);
        for (const b of balls.slice(i + 1)) {
          assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 2 * BALL_RADIUS, `${map.key} #${seed} 出生重叠`);
        }
      });
    }
  }
});

test('相位穿墙从对侧朝场内重新进场，任意方向都不会落在场外', () => {
  for (const map of SHAPED) {
    const size = shapedArenaSize(map, 900);
    const edges = edgesFor(map, size);
    for (let i = 0; i < 40; i++) {
      const vx = Math.cos(i * 0.157) * 320;
      const vy = Math.sin(i * 0.157) * 320;
      const body = { x: size.width / 2, y: size.height / 2, vx, vy };
      while (isInside(edges, body.x, body.y)) {
        body.x += vx / 60;
        body.y += vy / 60;
      }
      assert.equal(wrapAcross(edges, body), true);
      assert.ok(isInside(edges, body.x, body.y), `${map.key} 落在场外`);
      assert.ok(isInside(edges, body.x + vx / 60, body.y + vy / 60), `${map.key} 进场后又朝外`);
      assert.equal(wrapAcross(edges, body), false);
    }
  }
});

test('撞斜边算撞墙：壁垒获得护盾，事件法线朝内', () => {
  const engine = createMatch(MAP_BY_KEY.diamond, { width: 800, height: 640 }, ['shield', 'time']);
  const saved = engine.exportState();
  Object.assign(saved.balls[0], { x: 540, y: 200, vx: 320, vy: 0 });
  Object.assign(saved.balls[1], { x: 100, y: 320, vx: 0, vy: 0 });
  engine.importState(saved);
  const { events, snapshot } = engine.step(40);
  const [bounce] = events.filter((e) => e.type === 'wall_bounce' && e.roleKey === 'shield');
  assert.ok(bounce.normalX < 0 && bounce.normalY > 0);
  assert.equal(snapshot.balls[0].shield, 2);
});

test('折光射线在斜边上反射，全程不出界', () => {
  for (const map of SHAPED) {
    const size = shapedArenaSize(map, 900);
    const edges = edgesFor(map, size);
    for (let i = 0; i < 24; i++) {
      const ray = traceReflectedRay(size.width / 2, size.height / 2, i * 0.27, size.width, size.height, 4, edges);
      assert.equal(ray.length, 5);
      for (const { x2, y2 } of ray) assert.ok(isInside(edges, x2, y2, 5), `${map.key} 射线出界`);
    }
  }
});

test('会弹墙的技能在每种场地上都不把球和弹体带出界，并能正常打完', () => {
  const lineups = [
    ['angler', 'bubble', 'chest', 'parasite', 'split', 'hive'],
    ['magnet', 'mirror', 'origami', 'stitch', 'portal', 'frost'],
    ['sweeper', 'ghost', 'gladiator', 'referee', 'tide', 'charm'],
  ];
  for (const map of SHAPED) {
    const size = shapedArenaSize(map, 700);
    const edges = edgesFor(map, size);
    const inside = (body) => isInside(edges, body.x, body.y, -6);
    lineups.forEach((roles, seed) => {
      const engine = createMatch(map, size, roles, seed + 1);
      let snapshot = engine.snapshot();
      while (snapshot.mode === 'running' && snapshot.tick < 36000) {
        snapshot = engine.step(12).snapshot;
        for (const ball of snapshot.balls.filter((b) => b.alive)) {
          assert.ok(inside(ball), `${map.key} ${ball.roleKey} 出界`);
          const { boots = [], larvae = [], bubbles = [], chests = [], pins = [] } = ball.roleState;
          for (const body of [...boots, ...larvae, ...bubbles, ...chests, ...pins]) {
            assert.ok(inside(body), `${map.key} ${ball.roleKey} 的弹体出界`);
          }
        }
        for (const body of Object.values(snapshot.entities).flat()) {
          if (typeof body.x === 'number') assert.ok(inside(body), `${map.key} ${body.kind} 出界`);
        }
      }
      assertFiniteEnd(snapshot, `${map.key} #${seed}`);
    });
  }
});

test('存档续跑后斜边仍然有效', () => {
  const map = MAP_BY_KEY.hexagon;
  const engine = createMatch(map, shapedArenaSize(map, 800), ['wind', 'magnet', 'frost']);
  engine.step(500);
  const saved = JSON.parse(JSON.stringify(engine.exportState()));
  const restored = new MatchEngine();
  restored.importState(saved);
  engine.importState(saved);
  assert.deepEqual(restored.step(900).snapshot, engine.step(900).snapshot);
});
