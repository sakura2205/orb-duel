// 设置弹窗：地图选择、随机地图与道具开关进入下一局配置。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP_CATALOG } from '../../src/config/maps.js';
import { MapSelect } from '../../src/client/ui/map-select.js';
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
    'items-note': {},
    'picker-settings': {},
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
  assert.equal(elements['picker-settings'].textContent, '地图：熔岩 · 设置');
  assert.match(elements['items-note'].textContent, /护盾.*疾速/);
});

test('随机地图每局重新抽取，且不会抽到空场', () => {
  const { root } = createRoot();
  let roll = 0;
  const maps = new MapSelect({ root, random: () => roll });
  maps.select('random');
  assert.equal(maps.nextMapKey(), 'pillars');
  roll = 0.999;
  assert.equal(maps.nextMapKey(), 'chaos');
});
