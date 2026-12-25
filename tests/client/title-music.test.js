import test from 'node:test';
import assert from 'node:assert/strict';

import { TitleMusic } from '../../src/client/audio/title-music.js';

function createFakeAudio() {
  const started = [];
  const param = () => ({
    value: 0,
    setValueAtTime(value) { assert.ok(Number.isFinite(value)); },
    linearRampToValueAtTime(value) { assert.ok(value > 0); },
    exponentialRampToValueAtTime(value) { assert.ok(value > 0, '指数包络不能到 0'); },
    cancelScheduledValues() {},
    setTargetAtTime(value) { this.value = value; },
  });
  const node = () => ({
    gain: param(),
    frequency: param(),
    connect() {},
    start(at) { started.push(at); },
    stop() {},
  });
  class FakeContext {
    currentTime = 0;
    sampleRate = 100;
    createGain = node;
    createOscillator = node;
    createBufferSource = node;
    createBiquadFilter = node;
    createBuffer = (_channels, length) => ({ getChannelData: () => new Float32Array(length) });
    resume = () => Promise.resolve();
    close = () => {};
  }
  return { FakeContext, started };
}

test('开始界面音乐：首次操作后出声，离开或关闭时停止排音符', async () => {
  const previous = globalThis.AudioContext;
  const { FakeContext, started } = createFakeAudio();
  globalThis.AudioContext = FakeContext;
  const listeners = new Map();
  const root = {
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
  };
  try {
    const music = new TitleMusic({ root });
    music.tick(true);
    assert.equal(started.length, 0, '浏览器允许前保持安静');

    listeners.get('pointerdown')();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(listeners.size, 0, '开始播放后不再监听');
    for (let i = 0; i < 600; i++) {
      music.tick(true);
      music.rig.ac.currentTime += 0.05;
    }
    assert.ok(started.length > 500, '整首循环曲都能排出');
    assert.ok(music.rig.bus.gain.value > 0);

    const count = started.length;
    music.tick(false);
    assert.equal(music.rig.bus.gain.value, 0);
    assert.equal(music.toggle(), false);
    music.tick(true);
    assert.equal(started.length, count);
    assert.equal(music.toggle(), true);
    music.tick(true);
    assert.ok(started.length > count);
    music.destroy();
  } finally {
    globalThis.AudioContext = previous;
  }
});
