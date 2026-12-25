import test from 'node:test';
import assert from 'node:assert/strict';

import { RelayDrawView } from '../../src/client/ui/relay-draw.js';
import { drawRelaySeats } from '../../src/client/runtime/random-roster.js';
import { rolesByAbility, ROLE_ABILITIES } from '../../src/config/abilities.js';
import { ROLE_BY_KEY, ROLE_CATALOG } from '../../src/config/catalog.js';

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const elements = Object.fromEntries(['relay-draw', 'relay-reels', 'relay-draw-skip'].map((id) => [id, {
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

test('车轮战抽人：逐列停下，每个抽中的角色都亮出图片与名字，再开打一次', (t) => {
  const { view, elements, stops } = setup(t);
  const seats = drawRelaySeats({ teams: 2, size: 3 });
  let done = 0;
  view.play(seats, () => { done += 1; });
  assert.equal(elements['relay-draw'].open, true);
  const finals = [...elements['relay-reels'].innerHTML.matchAll(/reel-strip"><img data-key="(\w+)">/g)].map(([, key]) => key);
  assert.deepEqual(finals, seats.map((seat) => seat.roleKey));
  for (const { roleKey } of seats) assert.ok(elements['relay-reels'].innerHTML.includes(`<span>${ROLE_BY_KEY[roleKey].name}</span>`));
  t.mock.timers.tick(1200);
  assert.deepEqual(stops, [0]);
  assert.equal(done, 0);
  t.mock.timers.tick(1000);
  assert.equal(done, 0, '停稳后先亮相');
  t.mock.timers.tick(5000);
  assert.deepEqual(stops, [0, 1, 2]);
  assert.equal(done, 1);
  assert.equal(elements['relay-draw'].open, false);
});

test('车轮战抽人：先跳过动画看结果，再点一次立即开打；关掉弹窗则不开打', (t) => {
  const { view, elements } = setup(t);
  let done = 0;
  const seats = drawRelaySeats({ teams: 3, size: 2 });
  view.play(seats, () => { done += 1; });
  elements['relay-draw-skip'].onclick();
  assert.equal(done, 0);
  elements['relay-draw-skip'].onclick();
  assert.equal(done, 1);
  view.play(seats, () => { done += 1; });
  elements['relay-draw'].close();
  t.mock.timers.tick(20000);
  assert.equal(done, 1);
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
