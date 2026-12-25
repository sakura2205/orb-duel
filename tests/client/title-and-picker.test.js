import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { ROLE_CATALOG } from '../../src/config/catalog.js';
import { MAX_SEATS, MIN_SEATS } from '../../src/config/constants.js';
import { RELAY_SIZE_MAX, RELAY_TEAMS_MAX } from '../../src/config/teams.js';
import { drawBrawlSeats, drawRelaySeats, pickRandomRoles } from '../../src/client/runtime/random-roster.js';
import { MatchMenuView } from '../../src/client/ui/match-menu.js';
import { PickerView } from '../../src/client/ui/picker.js';
import { SettingsView } from '../../src/client/ui/settings.js';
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

test('随机乱斗人数落在范围内且两端都能取到，两端相同就是固定人数', () => {
  const sizeAt = (roll, range) => drawBrawlSeats(range, () => roll).length;
  assert.equal(sizeAt(0, { min: 2, max: 8 }), 2);
  assert.equal(sizeAt(0.999, { min: 2, max: 8 }), 8);
  assert.equal(sizeAt(0, { min: 5, max: 5 }), 5);
  assert.equal(sizeAt(0.999, { min: 5, max: 5 }), 5);
});

test('设置里的人数范围：一端越过另一端时一起移动', () => {
  const { root, elements } = createRoot(['brawl-min', 'brawl-min-value', 'brawl-max', 'brawl-max-value']);
  const settings = new SettingsView({ root });
  assert.deepEqual(settings.getBrawlRange(), { min: MIN_SEATS, max: MAX_SEATS });
  const drag = (id, value) => {
    elements[id].value = String(value);
    elements[id].oninput();
  };
  drag('brawl-max', 4);
  drag('brawl-min', 6);
  assert.deepEqual(settings.getBrawlRange(), { min: 6, max: 6 });
  drag('brawl-max', 3);
  assert.deepEqual(settings.getBrawlRange(), { min: 3, max: 3 });
  assert.equal(elements['brawl-min-value'].textContent, '3');
  settings.destroy();
});

test('车轮战抽人：每队人数相同，队伍数和人数拉满时角色仍不重复', () => {
  const seats = drawRelaySeats({ teams: RELAY_TEAMS_MAX, size: RELAY_SIZE_MAX });
  assert.equal(seats.length, RELAY_TEAMS_MAX * RELAY_SIZE_MAX);
  assert.equal(new Set(seats.map((seat) => seat.roleKey)).size, seats.length);
  assert.equal(new Set(seats.map((seat) => seat.factionId)).size, RELAY_TEAMS_MAX);
});

test('pickRandomRoles 抽取不重复角色、遵守排除名单，角色不足时全部返回', () => {
  const all = ROLE_CATALOG.map((meta) => meta.key);
  const team = pickRandomRoles(8, { exclude: ['sword', 'vampire'] });
  assert.equal(new Set(team).size, 8);
  assert.ok(!team.includes('sword') && !team.includes('vampire'));
  assert.deepEqual(pickRandomRoles(2, { random: () => 0 }), all.slice(0, 2));
  assert.deepEqual(pickRandomRoles(all.length + 5).sort(), [...all].sort());
});

function openPicker() {
  const { root, elements } = createRoot(['options', 'menuHeading', 'cards', 'seats', 'seat-count', 'active-seat', 'apply']);
  const applied = [];
  const picker = new PickerView({
    root,
    getMatchOptions: () => ({ width: 900, height: 500 }),
    onApply: (command) => applied.push(command),
  });
  picker.open({ balls: [{ roleKey: 'sword' }, { roleKey: 'vampire' }] });
  const click = (id, dataset) => elements[id].onclick({ target: { closest: () => ({ dataset }) } });
  return { picker, elements, applied, click };
}

test('选角：点角色只是选中，再点＋才上场；未选中时＋不可用', () => {
  const { picker, elements, click } = openPicker();
  assert.match(elements.seats.innerHTML, /data-add[^>]* disabled/);
  click('seats', { add: '' });
  assert.deepEqual(picker.team, ['sword', 'vampire']);

  click('cards', { role: 'gravity' });
  assert.deepEqual(picker.team, ['sword', 'vampire'], '点角色不改动阵容');
  assert.equal(elements['active-seat'].textContent, '已选 引力使 · 点＋上场或点席位换人');
  assert.doesNotMatch(elements.seats.innerHTML, / disabled/);

  click('seats', { add: '' });
  click('seats', { add: '' });
  assert.deepEqual(picker.team, ['sword', 'vampire', 'gravity', 'gravity'], '连点＋可重复上场');
});

test('选角：点席位再点角色只换这一席，换完后点角色恢复为选中', () => {
  const { picker, elements, applied, click } = openPicker();
  click('seats', { seat: '1' });
  assert.equal(elements['active-seat'].textContent, 'P2 吸血鬼 · 点角色更换');
  assert.match(elements.seats.innerHTML, / disabled/, '等待换人时＋不可用');
  click('cards', { role: 'gravity' });
  assert.deepEqual(picker.team, ['sword', 'gravity']);

  click('cards', { role: 'time' });
  assert.deepEqual(picker.team, ['sword', 'gravity'], '不会继续替换刚换过的席位');

  elements.apply.onclick();
  assert.equal(elements.options.open, false);
  assert.deepEqual(applied[0].seats.map((seat) => seat.roleKey), ['sword', 'gravity']);
  assert.equal(applied[0].width, 900);
});

test('选角：再点一次席位取消换人', () => {
  const { picker, click } = openPicker();
  click('seats', { seat: '0' });
  click('seats', { seat: '0' });
  click('cards', { role: 'time' });
  assert.deepEqual(picker.team, ['sword', 'vampire']);
});

test('选角：先点角色再点席位也能换人，且只换一次', () => {
  const { picker, elements, click } = openPicker();
  click('cards', { role: 'gravity' });
  click('seats', { seat: '1' });
  assert.deepEqual(picker.team, ['sword', 'gravity']);
  assert.equal(picker.activeSeat, null);

  click('seats', { seat: '0' });
  assert.deepEqual(picker.team, ['sword', 'gravity'], '换完后点席位只是选中');
  assert.equal(elements['active-seat'].textContent, 'P1 剑客 · 点角色更换');
});

test('选角：角色用＋上场后点席位不会被误换，重新点选后可以换', () => {
  const { picker, elements, click } = openPicker();
  click('cards', { role: 'gravity' });
  click('seats', { add: '' });
  assert.equal(elements['active-seat'].textContent, '再点＋可多加一个 引力使');
  click('seats', { seat: '0' });
  assert.deepEqual(picker.team, ['sword', 'vampire', 'gravity']);
  click('seats', { seat: '0' });

  click('cards', { role: 'time' });
  for (let i = 0; i < MAX_SEATS; i++) click('seats', { add: '' });
  click('cards', { role: 'frost' });
  assert.equal(elements['active-seat'].textContent, '已选 霜法师 · 点席位换人', '满员时只提示换人');
  click('seats', { seat: '7' });
  assert.equal(picker.team[7], 'frost');
});

test('选角席位：最多 8 人、最少 2 人，移除前面的席位不影响等待换人的席位', () => {
  const { picker, elements, click } = openPicker();
  assert.doesNotMatch(elements.seats.innerHTML, /data-remove/, '两人时不可再减');
  click('cards', { role: 'gravity' });
  for (let i = 0; i < MAX_SEATS; i++) click('seats', { add: '' });
  assert.equal(picker.team.length, MAX_SEATS);
  assert.doesNotMatch(elements.seats.innerHTML, /data-add/, '满员后隐藏 ＋');
  assert.equal(elements['active-seat'].textContent, '已满 8 人 · 点席位换人');

  click('seats', { seat: '1' });
  click('seats', { remove: '0' });
  assert.equal(picker.activeSeat, 0);
  click('cards', { role: 'time' });
  assert.equal(picker.team[0], 'time');

  for (let i = 0; i < MAX_SEATS; i++) click('seats', { remove: '0' });
  assert.equal(picker.team.length, MIN_SEATS);
});

test('角色图鉴：只浏览角色，不影响之后选角的阵容', () => {
  const { picker, elements, click } = openPicker();
  const toggled = [];
  elements.options.classList = { toggle: (name, on) => toggled.push([name, on]) };
  picker.close();

  picker.openCodex();
  assert.equal(elements.options.open, true);
  assert.equal(elements.menuHeading.textContent, '角色图鉴');
  click('cards', { role: 'time' });
  assert.equal(picker.pickedRole, 'time');
  assert.deepEqual(picker.team, []);
  picker.close();

  picker.open({ balls: [{ roleKey: 'frost' }, { roleKey: 'frost' }] });
  assert.equal(elements.menuHeading.textContent, '选择角色');
  assert.deepEqual(toggled, [['codex', true], ['codex', false]]);
  const colors = [...elements.seats.innerHTML.matchAll(/--t:(#\w+)/g)].map((m) => m[1]);
  assert.equal(new Set(colors).size, 2, '重复角色的席位颜色不同');
});

test('对战菜单：继续关闭菜单，其余项触发对应动作，方向键循环', () => {
  const { root, elements } = createRoot(['match-menu', 'menu-resume', 'menu-random', 'menu-settings', 'menu-title']);
  const calls = [];
  const menu = new MatchMenuView({
    root,
    actions: { random: () => calls.push('random'), settings: () => calls.push('settings'), title: () => calls.push('title') },
  });
  menu.open();
  assert.equal(root.activeElement, elements['menu-resume']);
  elements['match-menu'].onkeydown({ key: 'ArrowUp', preventDefault() {} });
  assert.equal(root.activeElement, elements['menu-title']);
  for (const name of ['random', 'settings', 'title']) elements[`menu-${name}`].onclick();
  assert.deepEqual(calls, ['random', 'settings', 'title']);
  elements['menu-resume'].onclick();
  assert.equal(elements['match-menu'].open, false);
});

const TITLE_IDS = ['title', 'title-continue', 'title-start', 'title-random', 'title-codex', 'title-settings'];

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
