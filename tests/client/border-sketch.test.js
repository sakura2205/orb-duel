// 手绘边框：画笔、直线、圆弧、首尾相接与整理成轮廓。
import test from 'node:test';
import assert from 'node:assert/strict';
import { BorderSketch, toOutline } from '../../src/client/ui/border-sketch.js';
import { MapDraft } from '../../src/client/ui/map-draft.js';
import { validateCustomMap } from '../../src/config/custom-map.js';
import { areaOf, isOutlineValid } from '../../src/config/outline.js';
import { shapePoints } from '../../src/config/shapes.js';
import { MatchEngine } from '../../src/engine/MatchEngine.js';

const SNAP = 20;
const at = (x, y) => ({ x, y });
const isNear = (a, b, reach = 1e-6) => Math.hypot(a.x - b.x, a.y - b.y) <= reach;

function draw(sketch, tool, ...points) {
  sketch.begin(tool, points[0]);
  for (const point of points.slice(1)) sketch.extend(point);
  return sketch.finish(SNAP);
}

function blankDraft() {
  return new MapDraft({ name: '手绘', shape: 'rect', width: 1000, height: 600, corners: shapePoints('rect', 1000, 600), terrain: [] });
}

test('直线笔直，接近水平时自动对正，下一笔接着上一笔，回到起点自动接上', () => {
  const sketch = new BorderSketch();
  draw(sketch, 'line', at(100, 100), at(500, 110));
  assert.ok(Math.abs(sketch.end.y - 100) < 1e-9);
  assert.equal(sketch.path.length, 2);
  draw(sketch, 'line', at(700, 300), at(700, 500));
  assert.ok(isNear(sketch.path[1], sketch.strokes[1].points[0]));
  assert.equal(sketch.isClosed, false);
  draw(sketch, 'line', at(300, 300), at(110, 95));
  assert.equal(sketch.isClosed, true);
  assert.equal(sketch.toOutline().length, 3);
  sketch.undo();
  assert.equal(sketch.isClosed, false);
});

test('曲线上的点全部落在同一个圆上，拖动弧度可以变成半圆、反向或拉平', () => {
  const sketch = new BorderSketch();
  draw(sketch, 'curve', at(0, 0), at(400, 0));
  sketch.bendTo(at(200, -200));
  const arc = sketch.path;
  assert.ok(arc.length > 12);
  for (const point of arc) assert.ok(Math.abs(Math.hypot(point.x - 200, point.y) - 200) < 1e-6);
  assert.ok(arc.every((point) => point.y <= 1e-6));
  assert.ok(isNear(sketch.bendHandle, at(200, -200)));
  sketch.bendTo(at(900, 100));
  assert.ok(isNear(sketch.bendHandle, at(200, 100)), '只取垂直方向的高度');
  assert.ok(isNear(sketch.end, at(400, 0)));
  sketch.bendTo(at(200, 0));
  assert.equal(sketch.path.length, 2);
});

test('画笔去掉手抖，点一下不算一笔', () => {
  const sketch = new BorderSketch();
  assert.equal(draw(sketch, 'pen', at(100, 100)), false);
  const shaky = Array.from({ length: 120 }, (_, i) => at(100 + i * 4, 100 + (i % 2)));
  assert.equal(draw(sketch, 'pen', ...shaky), true);
  assert.ok(sketch.path.length < 8, `${sketch.path.length} 个点`);
  sketch.undo();
  sketch.undo();
  assert.equal(sketch.isEmpty, true);
});

test('整理轮廓：逆时针画、画过头、带尖刺和点数过多都能得到合法边框', () => {
  const ring = (count, radius) => Array.from({ length: count }, (_, i) => {
    const angle = (i * 2 * Math.PI) / count;
    return at(500 + radius(i) * Math.cos(angle), 400 + radius(i) * Math.sin(angle));
  });
  const cases = {
    逆时针: ring(40, () => 300).reverse(),
    画过头: [at(100, 100), at(700, 100), at(700, 500), at(200, 500), at(200, 20)],
    尖刺: [at(100, 100), at(400, 100), at(410, -300), at(420, 100), at(800, 100), at(800, 600), at(100, 600)],
    点数过多: ring(900, (i) => 300 + 40 * Math.sin(i / 20)),
    花瓣: ring(120, (i) => 260 + 120 * Math.sin((i * 2 * Math.PI * 5) / 120)),
  };
  for (const [name, points] of Object.entries(cases)) {
    const outline = toOutline(points);
    assert.ok(outline && isOutlineValid(outline), name);
    assert.ok(areaOf(outline) > 100000, `${name} 留下了主要的一圈`);
    const draft = blankDraft();
    draft.add('pillar', 990, 10);
    assert.equal(draft.setOutline(outline), true, name);
    assert.deepEqual(validateCustomMap(draft.map), [], name);
  }
  assert.equal(toOutline([at(0, 0), at(300, 0), at(600, 1)]), null, '围不出面积');
});

test('画得很小时等比放大到能用的尺寸；手绘边框仍可调宽高、拉角和开打', () => {
  const draft = blankDraft();
  const notch = [at(0, 0), at(200, 0), at(200, 60), at(120, 60), at(120, 140), at(200, 140), at(200, 200), at(0, 200)];
  assert.equal(draft.setOutline(notch), true);
  assert.deepEqual([draft.map.shape, draft.map.width, draft.map.height], ['free', 350, 350]);
  assert.equal(draft.resize(1000, 800), true);
  assert.equal(draft.moveCorner(3, 500, 260), true);
  draft.settleCorners();
  assert.deepEqual(validateCustomMap(draft.map), []);
  assert.equal(MatchEngine.inspectMap(draft.map), null);
});
