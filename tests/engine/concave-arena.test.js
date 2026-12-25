// 往里凹的场地：边界判断、反弹、穿墙、激光与各角色对局。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { BALL_RADIUS } from '../../src/config/constants.js';
import { bounceInside, castToBorder, edgesOf, isInside, keepInside, wrapAcross } from '../../src/engine/rules/arena.js';
import { isInsideOutline } from '../../src/config/outline.js';
import { traceReflectedRay } from '../../src/engine/roles/lux.js';
import { createRng } from '../../src/engine/rng.js';
import { ROLE_KEYS, assertFiniteEnd, runToFinish } from './support/soak.js';

/** 上边正中往下凹进一块的 U 形场地。 */
const U_SHAPE = [[0, 0], [350, 0], [350, 350], [650, 350], [650, 0], [1000, 0], [1000, 700], [0, 700]].map(([x, y]) => ({ x, y }));
const EDGES = edgesOf(U_SHAPE);
const uMap = { name: 'U', shape: 'free', width: 1000, height: 700, corners: U_SHAPE, terrain: [] };

test('凹口里算场外；内外判断与轮廓一致', () => {
  const rng = createRng(3);
  for (let i = 0; i < 3000; i++) {
    const x = rng.next() * 1000;
    const y = rng.next() * 700;
    assert.equal(isInside(EDGES, x, y), isInsideOutline(U_SHAPE, x, y), `${x}, ${y}`);
  }
  assert.equal(isInside(EDGES, 500, 100), false);
  assert.equal(isInside(EDGES, 500, 370, BALL_RADIUS), false);
  assert.equal(isInside(EDGES, 500, 380, BALL_RADIUS), true);
});

test('任意位置都能推回场内并留出球的半径', () => {
  const rng = createRng(4);
  for (let i = 0; i < 2000; i++) {
    const point = { x: rng.next() * 1000, y: rng.next() * 700 };
    keepInside(EDGES, point, BALL_RADIUS);
    assert.ok(isInside(EDGES, point.x, point.y, BALL_RADIUS), JSON.stringify(point));
  }
});

test('撞到凹角的尖端时，从尖端朝球心的方向弹开', () => {
  const ball = { x: 340, y: 360, vx: 100, vy: -100 };
  const contact = bounceInside(EDGES, ball, BALL_RADIUS);
  assert.ok(Math.abs(contact.normalX + Math.SQRT1_2) < 1e-9 && Math.abs(contact.normalY - Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(ball.vx + 100) < 1e-6 && Math.abs(ball.vy - 100) < 1e-6);
});

test('穿墙沿来路退到最近的对边，不会跨过凹口', () => {
  const ball = { x: 355, y: 200, vx: 300, vy: 0 };
  assert.equal(wrapAcross(EDGES, ball), true);
  assert.ok(Math.abs(ball.x) < 1e-6);
  assert.equal(wrapAcross(EDGES, { x: 200, y: 200, vx: 300, vy: 0 }), false);
});

test('射线停在凹口的边上，激光折线不穿出场地', () => {
  assert.equal(castToBorder(EDGES, { x: 100, y: 200, dx: 1, dy: 0 }).t, 250);
  assert.equal(castToBorder(EDGES, { x: 100, y: 500, dx: 1, dy: 0 }).t, 900);
  for (let i = 0; i < 360; i++) {
    for (const { x1, y1, x2, y2 } of traceReflectedRay(200, 500, (i * Math.PI) / 180, 1000, 700, 4, EDGES)) {
      for (let t = 0; t <= 1; t += 0.02) {
        assert.ok(isInside(EDGES, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, -1), `${i}°`);
      }
    }
  }
});

test('通道太窄时指出过不去的一侧', () => {
  assert.equal(MatchEngine.inspectMap(uMap), null);
  const narrow = U_SHAPE.map(({ x, y }) => ({ x, y: y === 350 ? 670 : y }));
  assert.match(MatchEngine.inspectMap({ ...uMap, corners: narrow }).message, /围死/);
});

test('全部角色在凹形场地里都能打完，球不出界', () => {
  for (let first = 0; first < ROLE_KEYS.length; first += 4) {
    const seats = [0, 1, 2, 3].map((i) => ({ roleKey: ROLE_KEYS[(first + i) % ROLE_KEYS.length] }));
    const engine = new MatchEngine({ seed: first + 1, width: 1000, height: 700, customMap: uMap, items: true, seats });
    engine.dispatch({ type: 'start' });
    const end = runToFinish(engine);
    assertFiniteEnd(end, `U 形 ${seats.map((seat) => seat.roleKey)}`);
    for (const ball of end.balls) assert.ok(isInside(EDGES, ball.x, ball.y, -1), `${ball.roleKey} 出界`);
  }
});

test('两名荆棘师同场时，一方阵亡带走自己的荆棘不影响另一方', () => {
  const engine = new MatchEngine({ seed: 5, seats: [{ roleKey: 'garden' }, { roleKey: 'garden' }, { roleKey: 'rock' }] });
  engine.dispatch({ type: 'start' });
  const saved = engine.exportState();
  const [first, second, third] = saved.balls;
  Object.assign(first, { x: 200, y: 260, vx: 0, vy: 0 });
  Object.assign(second, { x: 700, y: 260, vx: 0, vy: 0, hp: 1 });
  Object.assign(third, { x: 60, y: 60, vx: 0, vy: 0 });
  const thorn = (eid, ownerId, x) => ({ eid, kind: 'thorn', ownerId, ownerSlotIndex: saved.balls.findIndex((ball) => ball.id === ownerId), x, y: 260, born: saved.tick - 400 });
  saved.entities.thorns = [
    thorn(9001, first.id, 400), thorn(9002, second.id, 900), thorn(9003, second.id, 940), thorn(9004, first.id, 700),
  ];
  engine.importState(saved);
  const { snapshot } = engine.step(2);
  assert.equal(snapshot.balls[1].alive, false);
  assert.ok(snapshot.entities.thorns.every((item) => item.ownerId === first.id));
});
