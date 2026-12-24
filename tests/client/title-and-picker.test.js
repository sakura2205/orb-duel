import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { ROLE_CATALOG } from '../../src/config/catalog.js';
import { MAX_SEATS, MIN_SEATS } from '../../src/config/constants.js';
import { pickRandomRoles } from '../../src/client/runtime/random-roster.js';
import { PickerView } from '../../src/client/ui/picker.js';
import { TitleView } from '../../src/client/ui/title.js';

function createRoot(ids) {
  const root = { activeElement: null };
  const elements = Object.fromEntries(
    ids.map((id) => {
      const el = { id, open: false, hidden: false, children: [], innerHTML: '', textContent: '' };
      el.focus = () => { root.activeElement = el; };
      el.showModal = () => { el.open = true; };
      el.close = () => { el.open = false; };
      return [id, el];
    }),
  );
  root.getElementById = (id) => elements[id] ?? null;
  return { root, elements };
}

test('pickRandomRoles 抽取不重复角色、遵守排除名单，角色不足时全部返回', () => {
  const all = ROLE_CATALOG.map((meta) => meta.key);
  const team = pickRandomRoles(8, { exclude: ['sword', 'vampire'] });
  assert.equal(new Set(team).size, 8);
  assert.ok(!team.includes('sword') && !team.includes('vampire'));
  assert.deepEqual(pickRandomRoles(2, { random: () => 0 }), all.slice(0, 2));
  assert.deepEqual(pickRandomRoles(all.length + 5).sort(), [...all].sort());
});

function openPicker() {
  const { root, elements } = createRoot(['options', 'cards', 'seats', 'seat-count', 'active-seat', 'apply']);
  const applied = [];
  const picker = new PickerView({
    root,
    getArenaSize: () => ({ width: 900, height: 500 }),
    onApply: (command) => applied.push(command),
  });
  picker.open({ balls: [{ roleKey: 'sword' }, { roleKey: 'vampire' }] });
  const click = (id, dataset) => elements[id].onclick({ target: { closest: () => ({ dataset }) } });
  return { picker, elements, applied, click };
}

test('选角席位：开局只有 P1 P2，＋ 每次加一人直到 8 人，× 减到 2 人为止', () => {
  const { picker, elements, click } = openPicker();
  const seatCount = () => elements.seats.innerHTML.split('data-seat=').length - 1;

  assert.equal(seatCount(), 2);
  assert.match(elements.seats.innerHTML, /data-add/);
  assert.doesNotMatch(elements.seats.innerHTML, /data-remove/, '两人时不可再减');

  for (let count = MIN_SEATS + 1; count <= MAX_SEATS; count++) {
    click('seats', { add: '' });
    assert.equal(seatCount(), count);
    assert.equal(picker.activeSeat, count - 1, '新席位立即成为正在选人的席位');
  }
  assert.equal(new Set(picker.team).size, MAX_SEATS, '新增席位默认不与已有角色重复');
  assert.doesNotMatch(elements.seats.innerHTML, /data-add/, '满员后隐藏 ＋');
  click('seats', { add: '' });
  assert.equal(picker.team.length, MAX_SEATS);

  for (let i = 0; i < MAX_SEATS; i++) click('seats', { remove: '0' });
  assert.equal(picker.team.length, MIN_SEATS);
  assert.ok(picker.activeSeat < MIN_SEATS);
});

test('选角席位：点角色替换当前席位，移除前面的席位不会换掉正在选的人', () => {
  const { picker, elements, applied, click } = openPicker();
  click('seats', { add: '' });
  click('cards', { role: 'gravity' });
  click('seats', { seat: '1' });
  click('cards', { role: 'gravity' });
  assert.deepEqual(picker.team, ['sword', 'gravity', 'gravity'], '允许重复选角');

  click('seats', { seat: '2' });
  click('seats', { remove: '0' });
  assert.equal(picker.activeSeat, 1);
  assert.equal(elements['seat-count'].textContent, '2 / 8 人');

  elements.apply.onclick();
  assert.equal(elements.options.open, false);
  assert.deepEqual(applied[0].seats.map((seat) => seat.roleKey), ['gravity', 'gravity']);
  assert.equal(applied[0].width, 900);
});

const TITLE_IDS = ['title', 'title-continue', 'title-start', 'title-random', 'title-rules', 'title-settings'];

test('开始页菜单：方向键循环并跳过隐藏项，Esc 不关闭', () => {
  const { root, elements } = createRoot(TITLE_IDS);
  const title = new TitleView({ root });
  title.open();
  assert.equal(root.activeElement, elements['title-start']);

  const press = (key) => {
    let prevented = false;
    elements.title.onkeydown({ key, preventDefault: () => { prevented = true; } });
    return prevented;
  };
  press('ArrowUp');
  assert.equal(root.activeElement, elements['title-settings']);
  press('ArrowDown');
  assert.equal(root.activeElement, elements['title-start']);
  assert.equal(press('Escape'), true);
  assert.equal(press('Enter'), false, '回车交给按钮自身处理');

  title.open({ canContinue: true });
  assert.equal(root.activeElement, elements['title-continue']);
});

test('开始页画面：关闭时不绘制，减弱动态效果时保持静止', () => {
  const previous = globalThis.matchMedia;
  const run = (reduced) => {
    globalThis.matchMedia = () => ({ matches: reduced });
    const times = [];
    const title = new TitleView({ root: createRoot(TITLE_IDS).root, layers: [{ draw: (t) => times.push(t) }] });
    title.tick(0);
    assert.equal(times.length, 0);
    title.open();
    title.tick(1000);
    title.tick(1050);
    title.close();
    title.tick(1100);
    return times;
  };
  try {
    assert.deepEqual(run(false), [0, 0.05]);
    assert.deepEqual(run(true), [0, 0]);
  } finally {
    globalThis.matchMedia = previous;
  }
});

test('开始页在页面源码中默认打开，脚本接手后转为模态', () => {
  assert.match(readFileSync('index.html', 'utf8'), /<dialog id="title" open /);

  const { root, elements } = createRoot(TITLE_IDS);
  const calls = [];
  const dialog = elements.title;
  dialog.open = true;
  dialog.close = () => { calls.push('close'); dialog.open = false; };
  dialog.showModal = () => { calls.push('showModal'); dialog.open = true; };
  new TitleView({ root }).open();
  assert.deepEqual(calls, ['close', 'showModal']);
});
