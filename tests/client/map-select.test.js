// 设置弹窗：地图选择、随机地图与道具开关进入下一局配置。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP_BY_KEY, MAP_CATALOG, TERRAIN_CATALOG } from '../../src/config/maps.js';
import { MapSelect } from '../../src/client/ui/map-select.js';
import { RulesView } from '../../src/client/ui/rules.js';
import { SettingsView } from '../../src/client/ui/settings.js';

function createRoot() {
  const buttons = [];
  const elements = {
    maps: {
      children: buttons,
      set innerHTML(html) {
        buttons.length = 0;
        for (const [, map] of html.matchAll(/data-map="(\w+)"/g)) {
          const attrs = {};
          buttons.push({ dataset: { map }, attrs, firstChild: {}, setAttribute: (k, v) => { attrs[k] = v; } });
        }
      },
    },
    'map-note': {},
    'map-legend': {},
    'items-note': {},
    'picker-settings': {},
    'rect-controls': {},
    'shape-controls': {},
    'shape-size-name': {},
    'shape-size-value': {},
    'shape-size': { value: '800' },
    'items-toggle': { checked: false },
  };
  const click = (key) => elements.maps.onclick({ target: { closest: () => ({ dataset: { map: key } }) } });
  return { root: { getElementById: (id) => elements[id] ?? null }, elements, buttons, click };
}

test('列出全部地图与随机项，点选后更新说明和选角页按钮', () => {
  const { root, elements, buttons, click } = createRoot();
  const settings = new SettingsView({ root });
  assert.deepEqual(buttons.map((b) => b.dataset.map), [...MAP_CATALOG.map((map) => map.key), 'random']);
  assert.deepEqual(settings.getMatchOptions(), { width: 1000, height: 520, mapKey: 'classic', items: false });

  click('volcano');
  elements['items-toggle'].checked = true;
  assert.deepEqual(settings.getMatchOptions(), { width: 1000, height: 520, mapKey: 'volcano', items: true });
  assert.deepEqual(buttons.filter((b) => b.attrs['aria-pressed'] === 'true').map((b) => b.dataset.map), ['volcano']);
  assert.match(elements['map-note'].textContent, /熔岩/);
  assert.match(elements['map-legend'].innerHTML, /石柱.*熔岩.*每 0\.5 秒受 3 点伤害/);
  assert.doesNotMatch(elements['map-legend'].innerHTML, /冰面/);
  assert.equal(elements['picker-settings'].textContent, '地图：熔岩 · 设置');
  assert.match(elements['items-note'].textContent, /护盾.*疾速/);
});

test('空场没有地形图例，随机列出全部地形；每种地形都有说明', () => {
  const { root, elements, click } = createRoot();
  new MapSelect({ root });
  assert.equal(elements['map-legend'].innerHTML, '');
  assert.equal(elements['map-note'].textContent, MAP_BY_KEY.classic.description);
  click('random');
  for (const { name } of TERRAIN_CATALOG) assert.ok(elements['map-legend'].innerHTML.includes(name));
  const used = new Set(MAP_CATALOG.flatMap((map) => map.terrain.map((item) => item.kind)));
  assert.deepEqual([...used].sort(), TERRAIN_CATALOG.map((terrain) => terrain.kind).sort());
});

test('非矩形地图只显示大小滑块，尺寸保持固定比例；随机时两组控件都显示', () => {
  const { root, elements, click } = createRoot();
  const settings = new SettingsView({ root });
  const shown = () => [!elements['rect-controls'].hidden, !elements['shape-controls'].hidden];
  assert.deepEqual(shown(), [true, false]);

  click('triangle');
  assert.deepEqual(shown(), [false, true]);
  elements['shape-size'].value = '1000';
  elements['shape-size'].oninput();
  assert.equal(elements['shape-size-value'].value, '1000');
  assert.deepEqual(settings.getMatchOptions(), { width: 1000, height: 870, mapKey: 'triangle', items: false });

  click('random');
  assert.deepEqual(shown(), [true, true]);
  click('ice');
  assert.deepEqual(shown(), [true, false]);
  assert.equal(settings.getMatchOptions().height, 520, '矩形尺寸不受影响');
});

test('对战「?」弹窗说明当前地图与场上角色', () => {
  const elements = Object.fromEntries(
    ['rules', 'role-list', 'rules-map-name', 'rules-map-note', 'rules-map-legend'].map((id) => [id, {}]),
  );
  const rules = new RulesView({ root: { getElementById: (id) => elements[id] ?? null } });
  rules.open({ mapKey: 'factory', balls: [{ roleKey: 'sword' }, { roleKey: 'sword' }] });
  assert.equal(elements['rules-map-name'].textContent, '地图：传送带');
  assert.match(elements['rules-map-legend'].innerHTML, /断墙.*传送带/);
  assert.equal(elements['role-list'].innerHTML.match(/剑客　/g).length, 1);
  assert.equal(elements.rules.open, true);
});

test('随机地图每局重新抽取，且不会抽到经典空场', () => {
  const { root } = createRoot();
  let roll = 0;
  const maps = new MapSelect({ root, random: () => roll });
  maps.select('random');
  assert.equal(maps.nextMapKey(), 'pillars');
  roll = 0.999;
  assert.equal(maps.nextMapKey(), 'triangle');
});
