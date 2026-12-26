import test from 'node:test';
import assert from 'node:assert/strict';

import { RelayDrawView } from '../../src/client/ui/relay-draw.js';
import { drawRelaySeats } from '../../src/client/runtime/random-roster.js';
import { rolesByAbility, ROLE_ABILITIES } from '../../src/config/abilities.js';
import { ROLE_BY_KEY, ROLE_CATALOG } from '../../src/config/catalog.js';

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const elements = Object.fromEntries(['relay-draw', 'relay-reels', 'relay-draw-again', 'relay-draw-skip'].map((id) => [id, {
    open: false,
    innerHTML: '',
    style: { setProperty() {} },
    classList: { toggle() {} },
    showModal() { this.open = true; },
    close() {
      this.open = false;
      this.onclose?.();
    },
  }]));
  const stops = [];
  const view = new RelayDrawView({
    root: { getElementById: (id) => elements[id] ?? null },
    portraits: { getImgHtml: (key) => `<img data-key="${key}">` },
    onStop: (order) => stops.push(order),
  });
  return { view, elements, stops };
}

test('车轮战抽人：逐列停下，每个抽中的角色都亮出图片与名字，等玩家点开打', (t) => {
  const { view, elements, stops } = setup(t);
  const seats = drawRelaySeats({ teams: 2, size: 3 });
  const started = [];
  view.play(() => seats, (final) => started.push(final));
  assert.equal(elements['relay-draw'].open, true);
  const finals = [...elements['relay-reels'].innerHTML.matchAll(/reel-strip"><img data-key="(\w+)">/g)].map(([, key]) => key);
  assert.deepEqual(finals, seats.map((seat) => seat.roleKey));
  for (const { roleKey } of seats) assert.ok(elements['relay-reels'].innerHTML.includes(`<span>${ROLE_BY_KEY[roleKey].name}</span>`));
  t.mock.timers.tick(1200);
  assert.deepEqual(stops, [0]);
  t.mock.timers.tick(60000);
  assert.deepEqual(stops, [0, 1, 2]);
  assert.equal(started.length, 0, '停稳后不会自己开打');
  elements['relay-draw-skip'].onclick();
  assert.deepEqual(started, [seats]);
  assert.equal(elements['relay-draw'].open, false);
});

test('车轮战抽人：可以反复重新抽取，用最后一次的阵容开打；关掉弹窗则不开打', (t) => {
  const { view, elements } = setup(t);
  const rounds = [];
  const started = [];
  const draw = () => {
    rounds.push(drawRelaySeats({ teams: 3, size: 2 }));
    return rounds.at(-1);
  };
  view.play(draw, (final) => started.push(final));
  elements['relay-draw-again'].onclick();
  elements['relay-draw-skip'].onclick();
  elements['relay-draw-again'].onclick();
  assert.equal(view.settled, false, '重抽后转轮重新转起来');
  assert.equal(rounds.length, 3);
  elements['relay-draw-skip'].onclick();
  assert.equal(started.length, 0);
  elements['relay-draw-skip'].onclick();
  assert.deepEqual(started, [rounds[2]]);

  view.play(draw, (final) => started.push(final));
  elements['relay-draw'].close();
  t.mock.timers.tick(60000);
  assert.equal(started.length, 1);
});

test('能力排序：两个方向都覆盖全部角色，问号垫底，同级保持图鉴顺序', () => {
  const catalog = ROLE_CATALOG.map(({ key }) => key);
  for (let axis = 0; axis < 6; axis++) {
    for (const isDescending of [true, false]) {
      const order = rolesByAbility(axis, isDescending);
      assert.deepEqual([...order].sort(), [...catalog].sort());
      const grades = order.map((key) => ROLE_ABILITIES[key][axis]).join('');
      assert.match(grades, isDescending ? /^∞*A*B*C*D*E*\?*$/ : /^E*D*C*B*A*∞*\?*$/);
      for (const grade of new Set(grades)) {
        const same = order.filter((key) => ROLE_ABILITIES[key][axis] === grade);
        assert.deepEqual(same, catalog.filter((key) => same.includes(key)));
      }
    }
  }
});
