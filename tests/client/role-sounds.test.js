import test from 'node:test';
import assert from 'node:assert/strict';

import { AudioConsumer } from '../../src/client/audio/consumer.js';
import { BOSS_VISUAL_PLUGINS } from '../../src/client/bosses/volcano.js';
import { ROLE_VISUAL_PLUGINS, RoleVisualRegistry } from '../../src/client/roles/index.js';
import { ROLE_CATALOG } from '../../src/config/catalog.js';
import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { SCENARIOS } from '../../src/engine/scenarios/presets.js';
import { EVENT_TYPES } from '../../src/protocol/events.js';

const EVENT_NAMES = new Set(Object.values(EVENT_TYPES));
const skillEntries = [...ROLE_VISUAL_PLUGINS, BOSS_VISUAL_PLUGINS[0]].flatMap(({ roleKey, audioProfile }) => (
  Object.entries(audioProfile.skills ?? {}).map(([key, voices]) => ({ roleKey, key, voices }))
));

/** 不接音频设备，只记录消费者要演奏的音。 */
function createRecorder() {
  const audio = new AudioConsumer({ registry: RoleVisualRegistry, throttleMs: 0 });
  const notes = [];
  audio._ac = {};
  audio.note = (...note) => { notes.push(note); return true; };
  return { audio, notes };
}

test('技能音效的键都指向真实事件，音高、时长与音量都在合理范围', () => {
  assert.equal(new Set(skillEntries.map(({ key }) => key)).size, skillEntries.length, '不同角色不得抢同一个键');
  for (const { key, voices } of skillEntries) {
    assert.ok(EVENT_NAMES.has(key.split(':')[0]), key);
    assert.ok(voices.length > 0, key);
    for (const { from, to, len, vol, delay } of voices) {
      assert.ok(from >= 30 && to >= 30 && from <= 8000 && to <= 8000, key);
      assert.ok(len > 0 && len <= 0.75 && vol > 0 && vol <= 0.32 && delay >= 0 && delay <= 0.5, key);
      // 噪声缓冲只有 0.4 秒，更长的部分会没有声音。
      assert.ok(voices.every((voice) => voice.type !== 'noise' || voice.len <= 0.4), key);
    }
  }
});

test('任意两个技能动作、任意两个角色的撞墙声都不相同', () => {
  const sounds = [
    ...skillEntries.map(({ key, voices }) => [key, voices]),
    ...ROLE_VISUAL_PLUGINS.map(({ roleKey, audioProfile }) => [`${roleKey} 撞墙`, audioProfile.bounce]),
  ];
  const heard = new Map();
  for (const [name, voices] of sounds) {
    const shape = JSON.stringify(voices);
    assert.equal(heard.get(shape), undefined, `${name} 与 ${heard.get(shape)} 相同`);
    heard.set(shape, name);
  }
});

test('每个角色在自己的演示里都能听到技能声，带动作的事件一个都不落下', () => {
  const audible = new Set();
  for (const { id, roleKey, durationSec } of SCENARIOS) {
    const { audio, notes } = createRecorder();
    const engine = MatchEngine.createScenarioEngine(id, { seed: 7 });
    const { events, snapshot } = engine.step(Math.ceil(durationSec * 120));
    for (const event of events) {
      if (event.type.startsWith('wall_') || !event.type.startsWith(`${roleKey}_`)) continue;
      notes.length = 0;
      audio.consume([event], snapshot);
      if (notes.length) audible.add(roleKey);
      else assert.equal(event.action, undefined, `${event.type}:${event.action} 没有声音`);
    }
  }
  assert.deepEqual(ROLE_CATALOG.map(({ key }) => key).filter((key) => !audible.has(key)), []);
});
