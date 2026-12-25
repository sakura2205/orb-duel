// 地图页面与地图工坊：选图、尺寸、自制地图的编辑、预设保存与草稿。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { validateCustomMap } from '../../src/config/custom-map.js';
import { MAP_CATALOG, TERRAIN_CATALOG } from '../../src/config/maps.js';
import { SHAPE_CATALOG } from '../../src/config/shapes.js';
import { MapDraft } from '../../src/client/ui/map-draft.js';
import { MapRoomView } from '../../src/client/ui/map-room.js';
import { RulesView } from '../../src/client/ui/rules.js';

/** 按需生成元素的页面桩；写入 innerHTML 时按 button 生成子元素。 */
function createRoot() {
  const elements = {};
  const create = () => {
    const el = {
      hidden: false, disabled: false, open: false, textContent: '', value: '', attrs: {}, dataset: {}, children: [], html: '',
      setAttribute(name, value) { this.attrs[name] = value; },
      showModal() { this.open = true; },
      close() { this.open = false; this.onclose?.(); },
      get innerHTML() { return this.html; },
      set innerHTML(html) {
        this.html = html;
        this.children = [...html.matchAll(/<button[^>]* data-(\w+)="([^"]+)"/g)].map(([, name, value]) =>
          Object.assign(create(), { dataset: { [name]: value }, firstChild: create(), lastChild: create() }));
      },
    };
    return el;
  };
  const byId = (id) => (elements[id] ??= create());
  Object.assign(byId('wide'), { value: '1000' });
  Object.assign(byId('tall'), { value: '520' });
  Object.assign(byId('shape-size'), { value: '800' });
  const pick = (list, name, value) => byId(list).onclick({ target: { closest: () => ({ dataset: { [name]: value } }) } });
  return { root: { getElementById: byId }, byId, pick };
}

function createStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

function openRoom({ storage = createStorage(), random } = {}) {
  const page = createRoot();
  const room = new MapRoomView({ root: page.root, inspectMap: MatchEngine.inspectMap, storage, random });
  const click = (id) => page.byId(id).onclick({ currentTarget: page.byId(id) });
  const slide = (id, value) => {
    page.byId(id).value = String(value);
    page.byId(id).oninput();
    page.byId(id).onchange?.();
  };
  return { ...page, room, storage, click, slide };
}

const blankMap = () => ({
  name: '测试', shape: 'rect', width: 1000, height: 520,
  corners: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 520 }, { x: 0, y: 520 }], terrain: [],
});

test('列出全部自带地图与随机项，选中后更新名称、说明、图例和选角页按钮', () => {
  const { room, byId, pick } = openRoom();
  assert.deepEqual(byId('maps').children.map((b) => b.dataset.map), [...MAP_CATALOG.map((map) => map.key), 'random']);
  assert.deepEqual(room.getMatchOptions(), { width: 1000, height: 520, mapKey: 'classic' });
  assert.equal(byId('map-legend').innerHTML, '');

  pick('maps', 'map', 'volcano');
  assert.deepEqual(room.getMatchOptions(), { width: 1000, height: 520, mapKey: 'volcano' });
  assert.deepEqual(byId('maps').children.filter((b) => b.attrs['aria-pressed'] === 'true').map((b) => b.dataset.map), ['volcano']);
  assert.match(byId('map-legend').innerHTML, /石柱.*熔岩.*每 0\.5 秒受 3 点伤害/);
  assert.doesNotMatch(byId('map-legend').innerHTML, /冰面/);
  assert.equal(byId('picker-maps').textContent, '地图：熔岩');
  assert.equal(byId('map-delete').hidden, true);

  pick('maps', 'map', 'random');
  for (const { name } of TERRAIN_CATALOG) assert.ok(byId('map-legend').innerHTML.includes(name));
  assert.equal(byId('map-edit').hidden, true);
});

test('矩形地图调宽高，自带的非矩形地图只调大小，随机时两组都显示', () => {
  const { room, byId, pick, slide } = openRoom();
  const shown = () => [!byId('rect-controls').hidden, !byId('shape-controls').hidden];
  assert.deepEqual(shown(), [true, false]);
  pick('maps', 'map', 'triangle');
  assert.deepEqual(shown(), [false, true]);
  slide('shape-size', 1000);
  assert.equal(byId('shape-size-value').value, '1000');
  assert.deepEqual(room.getMatchOptions(), { width: 1000, height: 870, mapKey: 'triangle' });
  pick('maps', 'map', 'random');
  assert.deepEqual(shown(), [true, true]);
  pick('maps', 'map', 'ice');
  slide('tall', 700);
  assert.deepEqual(room.getMatchOptions(), { width: 1000, height: 700, mapKey: 'ice' });
});

test('新建地图：放地形、调尺寸、改名、加入预设后可以开打，重新打开页面仍在', () => {
  const { room, byId, pick, click, slide, storage } = openRoom();
  click('map-new');
  pick('workshop-terrain', 'kind', 'wall');
  room.workshop.draft.add('wall', 500, 260);
  slide('item-halfX', 300);
  slide('item-angle', 45);
  slide('workshop-width', 1200);
  byId('workshop-name').onchange({ target: { value: '  <b>斜墙</b>  ' } });
  click('workshop-save');
  assert.equal(byId('workshop-save').textContent, '已加入预设');
  click('workshop-use');

  const { customMap, width, height } = room.getMatchOptions();
  assert.deepEqual([width, height], [1200, 520]);
  assert.deepEqual(customMap.terrain, [{ kind: 'wall', x: 600, y: 260, halfX: 150, halfY: 10, angle: 45 }]);
  assert.deepEqual([byId('rect-controls').hidden, byId('shape-controls').hidden], [true, true], '自制地图的尺寸在工坊里改');
  const [tile] = byId('my-maps').children;
  assert.equal(tile.lastChild.textContent, '<b>斜墙</b>');
  assert.doesNotMatch(byId('my-maps').innerHTML, /斜墙/, '玩家输入的名称不进 HTML');
  new MatchEngine({ width, height, customMap }).dispatch({ type: 'start' });

  const again = openRoom({ storage });
  assert.deepEqual(again.byId('my-maps').children.map((b) => b.dataset.map), ['preset-1']);
  again.pick('my-maps', 'map', 'preset-1');
  assert.deepEqual(again.room.getMatchOptions().customMap, customMap);
  again.click('map-delete');
  assert.equal(again.byId('my-maps').children.length, 1, '第一次点击只提示');
  again.click('map-delete');
  assert.equal(again.byId('my-maps').children.length, 0);
  assert.equal(again.room.getMatchOptions().mapKey, 'classic');
});

test('没保存就离开会留下草稿；多张草稿互不覆盖，修改预设可以更新原来的一张', () => {
  const { room, byId, pick, click } = openRoom();
  for (const kind of ['ice', 'lava']) {
    click('map-new');
    room.workshop.draft.add(kind, 500, 260);
    byId('workshop-name').onchange({ target: { value: kind } });
    byId('workshop').close();
  }
  const keys = () => byId('my-maps').children.map((b) => b.dataset.map);
  assert.deepEqual(keys(), ['draft-1', 'draft-2']);
  assert.equal(room.getMatchOptions().mapKey, 'classic', '只是返回时不改变当前选择');

  pick('my-maps', 'map', 'draft-1');
  assert.equal(room.getMatchOptions().customMap.terrain[0].kind, 'ice');
  click('map-edit');
  click('workshop-save');
  byId('workshop').close();
  assert.deepEqual(keys(), ['draft-2', 'preset-1']);
  assert.equal(room.selectedKey, 'preset-1');

  click('map-edit');
  byId('workshop-name').onchange({ target: { value: '新名字' } });
  assert.equal(byId('workshop-save').textContent, '保存修改');
  click('workshop-save');
  byId('workshop').close();
  assert.deepEqual(keys(), ['draft-2', 'preset-1']);
  assert.equal(room.getMatchOptions().customMap.name, '新名字');
});

test('有问题的地图不能使用或加入预设，返回后点它会回到工坊', () => {
  const { room, byId, pick, click } = openRoom();
  click('map-new');
  room.workshop.draft.add('portal', 300, 260);
  byId('workshop-name').onchange({ target: { value: '单门' } });
  assert.match(byId('workshop-status').textContent, /至少要放两个/);
  assert.equal(byId('workshop-use').disabled && byId('workshop-save').disabled, true);
  byId('workshop').close();
  pick('my-maps', 'map', 'draft-1');
  assert.equal(byId('workshop').open, true);
  assert.equal(room.getMatchOptions().mapKey, 'classic');
});

test('参考小球可以拖动，但不改变地图、撤销历史和保存状态', () => {
  const page = createRoot();
  const canvas = page.byId('workshop-canvas');
  const painter = new Proxy({ canvas }, { get: (target, key) => target[key] ?? (() => {}), set: () => true });
  Object.assign(canvas, {
    clientWidth: 1068, clientHeight: 588, getContext: () => painter, getBoundingClientRect: () => ({ left: 0, top: 0 }),
  });
  const { workshop } = new MapRoomView({ root: page.root, inspectMap: MatchEngine.inspectMap, storage: createStorage() });
  const map = { ...blankMap(), terrain: [{ kind: 'ice', x: 500, y: 260, r: 200 }] };
  workshop.open(map, { id: 1 });
  assert.deepEqual(workshop.ball, { x: 500, y: 260 });

  // 画布四周各留 34 像素，缩放正好是 1。
  canvas.onpointerdown({ clientX: 540, clientY: 300 });
  canvas.onpointermove({ clientX: 240, clientY: 200 });
  canvas.onpointerup();
  assert.deepEqual(workshop.ball, { x: 200, y: 160 });
  assert.deepEqual(workshop.draft.map, map);
  assert.deepEqual([workshop.dirty, workshop.draft.history.length], [false, 0]);

  canvas.onpointerdown({ clientX: 234, clientY: 194 });
  canvas.onpointermove({ clientX: -500, clientY: 194 });
  canvas.onpointerup();
  assert.equal(workshop.ball.x, 0, '不会拖出画面');
});

test('随机不会抽到经典空场，会抽到自己的预设', () => {
  let roll = 0;
  const { room, pick, click } = openRoom({ random: () => roll });
  click('map-new');
  click('workshop-save');
  click('workshop-use');
  pick('maps', 'map', 'random');
  assert.equal(room.getMatchOptions().mapKey, 'pillars');
  roll = 0.999;
  assert.equal(room.getMatchOptions().customMap.name, '我的地图1');
});

test('本地保存的数据损坏或被禁用时不影响使用', () => {
  const broken = { ...blankMap(), terrain: [{ kind: 'pillar', x: 1, y: 1, r: 9999 }] };
  for (const saved of ['{oops', '5', JSON.stringify([{ id: 1, map: broken }, { id: 2, map: blankMap() }])]) {
    const { room } = openRoom({ storage: createStorage({ 'orb-duel:maps': saved }) });
    assert.deepEqual(room.store.presets.map((preset) => preset.id), saved.startsWith('[') ? [2] : []);
  }
  const { byId, click } = openRoom({ storage: { getItem: () => null, setItem: () => { throw new Error('quota'); } } });
  click('map-new');
  click('workshop-save');
  assert.match(byId('workshop-status').textContent, /不允许保存/);
});

test('自带地图都能在工坊里修改，换算后的地图合法且能开打', () => {
  for (const { key } of MAP_CATALOG) {
    for (const [width, height] of [[1000, 520], [520, 1000], [1500, 1500]]) {
      const { room, pick, click, slide } = openRoom();
      pick('maps', 'map', key);
      slide('wide', width);
      slide('tall', height);
      slide('shape-size', 1500);
      click('map-edit');
      assert.deepEqual(validateCustomMap(room.workshop.draft.map), [], `${key} ${width}×${height}`);
      assert.equal(room.workshop.problem, null, `${key} ${width}×${height}`);
    }
  }
});

test('草稿：每种边框都能单独调宽高，角可以拉成内凹但不能交叉', () => {
  for (const { key } of SHAPE_CATALOG) {
    const draft = new MapDraft(blankMap());
    draft.setShape(key);
    assert.equal(draft.resize(900, 700), true, key);
    assert.deepEqual([draft.map.width, draft.map.height], [900, 700]);
    assert.deepEqual(validateCustomMap(draft.map), [], key);
  }
  const draft = new MapDraft(blankMap());
  draft.setShape('diamond');
  draft.add('pillar', 900, 260);
  assert.equal(draft.moveCorner(1, 450, 260), true, '可以往里凹');
  assert.equal(draft.moveCorner(1, -50, 100), false, '边不能交叉');
  assert.equal(draft.moveCorner(1, 760, 200), true);
  draft.settleCorners();
  assert.equal(draft.map.width, 760, '宽度重新贴合边框');
  assert.deepEqual(validateCustomMap(draft.map), [], '落到场外的地形被收回场内');
  assert.equal(draft.moveCorner(1, 9999, 200), false, '超出最大尺寸');
});

test('草稿：地形尺寸有上下限，中心不出边框，能复制、删除和撤销', () => {
  const draft = new MapDraft(blankMap());
  assert.equal(draft.add('lava', -5, 50), false);
  draft.add('belt', 100, 100);
  draft.commit();
  draft.setField('halfX', 5000);
  draft.setField('angle', -90);
  assert.deepEqual([draft.item.halfX, draft.item.angle], [750, 270]);
  draft.moveItem(-50, 300);
  assert.deepEqual([draft.item.x, draft.item.y], [100, 300], '碰到边时沿边滑动');
  draft.duplicate();
  assert.equal(draft.map.terrain.length, 2);
  draft.remove();
  assert.equal(draft.map.terrain.length, 1);
  assert.equal(draft.commit(), true);
  assert.equal(draft.commit(), false);
  draft.undo();
  assert.equal(draft.map.terrain[0].halfX, 140);
  draft.undo();
  assert.equal(draft.map.terrain.length, 0);
  assert.equal(draft.undo(), false);
});

test('对战「?」弹窗说明当前地图与场上角色，自制地图显示自己的名称', () => {
  const { root, byId } = createRoot();
  const rules = new RulesView({ root });
  rules.open({ mapKey: 'factory', balls: [{ roleKey: 'sword' }, { roleKey: 'sword' }] });
  assert.equal(byId('rules-map-name').textContent, '地图：传送带');
  assert.match(byId('rules-map-legend').innerHTML, /断墙.*传送带/);
  assert.equal(byId('role-list').innerHTML.match(/剑客　/g).length, 1);
  assert.equal(byId('rules').open, true);
  rules.open({ mapKey: 'custom', customMap: { ...blankMap(), terrain: [{ kind: 'ice', x: 1, y: 1, r: 50 }] }, balls: [] });
  assert.equal(byId('rules-map-name').textContent, '地图：测试');
  assert.match(byId('rules-map-legend').innerHTML, /冰面/);
});
