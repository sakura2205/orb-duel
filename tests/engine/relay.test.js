import test from 'node:test';
import assert from 'node:assert/strict';

import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { ROLE_CATALOG } from '../../src/config/catalog.js';
import { RELAY_SIZE_MAX, TEAM_CATALOG } from '../../src/config/teams.js';
import { createConfigureCommand, validateCommand } from '../../src/protocol/commands.js';

const ARENA = { width: 1000, height: 520 };

const seatsOf = (...teams) => teams.flatMap((roles, i) => roles.map((roleKey) => ({ roleKey, factionId: TEAM_CATALOG[i].key })));

function relay(seats, seed = 3) {
  const engine = new MatchEngine({ ...ARENA, seats, relay: true, seed });
  engine.dispatch({ type: 'start' });
  return engine;
}

function edit(engine, setup) {
  const saved = engine.exportState();
  setup(saved.balls);
  engine.importState(saved);
}

/** 让指定的球在下一次碰撞里倒下：贴到对手身上，只剩一点血。 */
function doom(engine, ...ids) {
  edit(engine, (balls) => {
    const fighters = balls.filter((ball) => ball.alive);
    fighters.forEach((ball, i) => Object.assign(ball, { x: 400 + i * 50, y: 260, vx: i ? -320 : 320, vy: 0, lockUntil: {}, touchIds: {} }));
    for (const ball of fighters) if (ids.includes(ball.id)) ball.hp = 1;
  });
  return engine.step(4);
}

const living = ({ balls }) => balls.filter((ball) => ball.alive);
const entered = (result) => result.events.filter((e) => e.type === 'ball_entered');

test('车轮战：每队只有第一名上场，其余按顺序候补', () => {
  const { balls, reserves } = relay(seatsOf(['snow', 'cat', 'frog'], ['rock', 'wind', 'tide'])).snapshot();
  assert.deepEqual(balls.map((ball) => ball.roleKey), ['snow', 'rock']);
  assert.deepEqual(reserves.map((seat) => seat.roleKey), ['cat', 'frog', 'wind', 'tide']);
});

test('车轮战：倒下后同队下一名立刻上场，对手不回血', () => {
  const engine = relay(seatsOf(['snow', 'cat'], ['rock', 'wind']));
  const result = doom(engine, 1);
  assert.equal(entered(result).length, 1);
  assert.equal(entered(result)[0].factionId, 'red');
  const [rival, entrant] = living(result.snapshot);
  assert.equal(entrant.roleKey, 'cat');
  assert.equal(entrant.hp, entrant.maxHp);
  assert.equal(rival.roleKey, 'rock');
  assert.ok(rival.hp < rival.maxHp);
  assert.ok(Math.hypot(entrant.x - rival.x, entrant.y - rival.y) > 150, '不会贴脸上场');
  assert.equal(result.snapshot.mode, 'running');
});

test('车轮战：一方打光候补才输，双方最后一名同归于尽算平局', () => {
  const engine = relay(seatsOf(['snow', 'cat'], ['rock', 'wind']));
  doom(engine, 1);
  const last = living(engine.snapshot()).find((ball) => ball.factionId === 'red');
  const { snapshot } = doom(engine, last.id);
  assert.equal(snapshot.mode, 'ended');
  assert.equal(snapshot.winnerFactionId, 'blue');
  assert.deepEqual(snapshot.reserves.map((seat) => seat.roleKey), ['wind']);

  const tie = relay(seatsOf(['snow'], ['rock']));
  const result = doom(tie, 1, 2).snapshot;
  assert.equal(result.mode, 'ended');
  assert.equal(result.winnerFactionId, null);
});

test('车轮战：同时倒下时，还有候补的一方换人获胜', () => {
  const result = doom(relay(seatsOf(['snow'], ['rock', 'wind'])), 1, 2);
  assert.equal(result.snapshot.mode, 'ended');
  assert.equal(result.snapshot.winnerFactionId, 'blue');
  assert.equal(living(result.snapshot)[0].roleKey, 'wind');
});

test('车轮战：全部角色都能中途上场，始终每队一颗在场，换下的球不会越积越多', () => {
  const keys = ROLE_CATALOG.map((role) => role.key);
  const teams = TEAM_CATALOG.map((_, i) => keys.slice(i * RELAY_SIZE_MAX, (i + 1) * RELAY_SIZE_MAX));
  const engine = relay(seatsOf(...teams));
  let entries = 0;
  let snapshot;
  do {
    const result = engine.step(60);
    snapshot = result.snapshot;
    entries += entered(result).length;
    const factions = living(snapshot).map((ball) => ball.factionId);
    assert.equal(new Set(factions).size, factions.length);
    assert.ok(snapshot.balls.length < 24);
  } while (snapshot.mode === 'running' && snapshot.tick < 120000);
  assert.equal(snapshot.mode, 'ended');
  assert.equal(entries + snapshot.reserves.length, keys.length - TEAM_CATALOG.length);
});

test('车轮战：存档往返后逐字节一致，重新开始沿用原阵容', () => {
  const seats = seatsOf(['snow', 'cat', 'frog'], ['rock', 'wind', 'tide']);
  const engine = relay(seats, 8);
  engine.step(3000);
  const copy = relay(seats, 1);
  copy.importState(JSON.parse(JSON.stringify(engine.exportState())));
  assert.deepEqual(copy.step(6000).snapshot, engine.step(6000).snapshot);
  const { snapshot } = engine.dispatch({ type: 'reset' });
  assert.equal(snapshot.balls.length, 2);
  assert.equal(snapshot.reserves.length, 4);
});

test('车轮战命令：缺队伍、队伍数或人数超限都会被拒绝', () => {
  const errorsOf = (seats) => validateCommand(createConfigureCommand({ ...ARENA, seats, relay: true }));
  const team = (key, count) => Array.from({ length: count }, () => ({ roleKey: 'sword', factionId: key }));
  assert.deepEqual(errorsOf([...team('red', 9), ...team('blue', 9)]), []);
  assert.ok(errorsOf([{ roleKey: 'sword' }, ...team('red', 1)]).length);
  assert.ok(errorsOf(team('red', 3)).length);
  assert.ok(errorsOf([...team('red', 10), ...team('blue', 1)]).length);
  assert.throws(() => new MatchEngine({ ...ARENA, seats: team('red', 3), relay: true }), /relay/);
  assert.throws(() => new MatchEngine({ ...ARENA, seats: [...team('red', 9), ...team('blue', 9)] }), /seats/);
});
