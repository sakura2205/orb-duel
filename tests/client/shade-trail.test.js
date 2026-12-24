import test from 'node:test';
import assert from 'node:assert/strict';

import shade from '../../src/client/roles/shade.js';

const noop = () => {};
const ctx = Object.fromEntries(
  ['save', 'restore', 'translate', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'fill', 'stroke'].map((name) => [name, noop]),
);

function drawGlows(trail, { tick = 0, stretched = {} } = {}) {
  const glows = [];
  shade.drawUnderlay(ctx, {
    ball: { id: 1, roleState: { trails: { 2: trail }, stretched } },
    snapshot: { tick, balls: [{ id: 2, alive: true }] },
    time: 0,
    sprites: { drawGlow: (_ctx, x, y, radius, color) => glows.push({ x, y, radius, color }) },
  });
  return glows;
}

const straight = (count, gap) => Array.from({ length: count }, (_, i) => [500 - i * gap, 200]);

test('噬影者影带由贴身到末端逐级变暗，影魂落在 0.8 秒判定点', () => {
  const glows = drawGlows(straight(50, 10));
  const colors = [...new Set(glows.map((glow) => glow.color))];
  assert.deepEqual(colors.slice(0, 4), ['#a35bff', '#7f38e6', '#5d22b4', '#401583']);
  assert.equal(glows.at(-1).x, 260, '第 24 个采样点');
});

test('噬影者影子被拉长时延伸到 1.6 秒判定点并改用品红色调', () => {
  const glows = drawGlows(straight(50, 10), { stretched: { 2: 480 } });
  assert.equal(glows[0].color, '#ff5ce1');
  assert.equal(glows.at(-1).x, 20, '第 48 个采样点');
});

test('噬影者影带不跨传送点连线，静止目标只画影魂', () => {
  const jump = [...straight(10, 10), ...straight(10, 10).map(([x]) => [x - 390, 200])];
  assert.ok(drawGlows(jump).every(({ x }) => x >= 400 || x <= 120), '传送间隔内不得有影带');
  assert.equal(drawGlows(straight(25, 0)).length, 2);
});

test('噬影者影子在两次采样之间平滑移动', () => {
  const at = (tick) => drawGlows(straight(50, 10), { tick }).at(-1).x;
  assert.deepEqual([at(0), at(1), at(2), at(3)], [260, 262.5, 265, 267.5]);
});
