// 开始界面音乐：小调街机风循环曲，全部由 Web Audio 实时合成，按节拍提前排好音符。
const BPM = 140;
const STEP_SECONDS = 60 / BPM / 4;
const STEPS_PER_BAR = 16;
const LOOKAHEAD_SECONDS = 0.35;
const VOLUME = 0.5;
const FADE_SECONDS = 0.5;
const STORAGE_KEY = 'orb-duel:music';

/** 每小节：低音根音与分解和弦（MIDI 音高）。前 8 小节铺垫，后 8 小节推高。 */
const Am = { root: 33, chord: [57, 60, 64, 69] };
const F = { root: 29, chord: [57, 60, 65, 69] };
const C = { root: 36, chord: [55, 60, 64, 67] };
const G = { root: 31, chord: [55, 59, 62, 67] };
const Dm = { root: 38, chord: [57, 62, 65, 69] };
const E = { root: 28, chord: [56, 59, 64, 68] };
const BARS = [Am, F, C, G, Am, F, Dm, E, F, G, Am, Am, F, G, E, E];

/** 主旋律：每小节若干 [起始步, 时值步数, 音高]。 */
const MELODY = [
  [[0, 3, 69], [3, 3, 72], [6, 2, 76], [8, 6, 74], [14, 2, 72]],
  [[0, 3, 69], [3, 3, 72], [6, 2, 77], [8, 8, 76]],
  [[0, 3, 67], [3, 3, 72], [6, 2, 76], [8, 6, 79], [14, 2, 76]],
  [[0, 6, 74], [6, 2, 71], [8, 8, 67]],
  [[0, 3, 69], [3, 3, 72], [6, 2, 76], [8, 6, 81], [14, 2, 79]],
  [[0, 3, 77], [3, 3, 76], [6, 2, 72], [8, 8, 69]],
  [[0, 3, 74], [3, 3, 77], [6, 2, 81], [8, 4, 79], [12, 4, 77]],
  [[0, 6, 76], [6, 6, 80], [12, 4, 83]],
  [[0, 2, 81], [2, 2, 79], [4, 4, 77], [8, 2, 77], [10, 2, 79], [12, 4, 81]],
  [[0, 2, 83], [2, 2, 81], [4, 4, 79], [8, 2, 79], [10, 2, 81], [12, 4, 83]],
  [[0, 6, 84], [6, 2, 83], [8, 4, 81], [12, 4, 76]],
  [[0, 2, 76], [2, 2, 79], [4, 8, 81]],
  [[0, 2, 81], [2, 2, 79], [4, 4, 77], [8, 4, 81], [12, 4, 84]],
  [[0, 4, 83], [4, 4, 79], [8, 4, 83], [12, 4, 86]],
  [[0, 8, 88], [8, 4, 86], [12, 4, 83]],
  [[0, 4, 80], [4, 4, 83], [8, 8, 76]],
];
export const LOOP_STEPS = BARS.length * STEPS_PER_BAR;

const frequency = (midi) => 440 * 2 ** ((midi - 69) / 12);

function createNoise(ac) {
  const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * 0.25), ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function shape(ac, bus, at, length, volume) {
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  gain.connect(bus);
  return gain;
}

function tone({ ac, bus }, at, length, from, volume, type, to = from) {
  const osc = ac.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + length);
  osc.connect(shape(ac, bus, at, length, volume));
  osc.start(at);
  osc.stop(at + length);
}

function hiss({ ac, bus, noise }, at, length, cutoff, volume) {
  const source = ac.createBufferSource();
  source.buffer = noise;
  const filter = ac.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = cutoff;
  source.connect(filter);
  filter.connect(shape(ac, bus, at, length, volume));
  source.start(at);
  source.stop(at + length);
}

/** 建立混音总线与噪声源；离线渲染也可使用。 */
export function createMusicRig(ac) {
  const bus = ac.createGain();
  bus.gain.value = 0;
  bus.connect(ac.destination);
  return { ac, bus, noise: createNoise(ac) };
}

/** 排入循环曲第 step 步（十六分音符）的全部声部。 */
export function scheduleStep(rig, step, at) {
  const position = step % LOOP_STEPS;
  const bar = Math.floor(position / STEPS_PER_BAR);
  const beat = position % STEPS_PER_BAR;
  const { root, chord } = BARS[bar];
  const lifted = bar >= BARS.length / 2;

  if (beat % 2 === 0) {
    const octave = beat % 4 === 2 ? 12 : 0;
    tone(rig, at, STEP_SECONDS * 1.8, frequency(root + octave), 0.34, 'triangle');
    tone(rig, at, STEP_SECONDS * 1.4, frequency(root + octave), 0.07, 'sawtooth');
  }
  tone(rig, at, STEP_SECONDS * 1.3, frequency(chord[(beat * (lifted ? 3 : 1)) % 4] + 12), 0.05, 'square');

  if (beat % 4 === 0) tone(rig, at, 0.16, 150, 0.45, 'sine', 42);
  if (beat === 4 || beat === 12) hiss(rig, at, 0.15, 1400, 0.26);
  if (beat % 4 === 2 || lifted) hiss(rig, at, 0.045, 7500, 0.1);

  for (const [start, length, note] of MELODY[bar]) {
    if (start !== beat) continue;
    const seconds = length * STEP_SECONDS;
    tone(rig, at, seconds * 1.1, frequency(note), 0.13, 'square');
    tone(rig, at + STEP_SECONDS * 3, seconds, frequency(note), 0.04, 'square');
  }
}

function readPreference() {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

function savePreference(enabled) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // 隐私模式可能禁用存储，本次选择仍然有效。
  }
}

export class TitleMusic {
  constructor({ root } = {}) {
    this.root = root ?? null;
    this.enabled = readPreference();
    this.rig = null;
    this.playing = false;
    this.step = 0;
    this.nextAt = 0;
    // 浏览器要求先有一次点击或按键才能出声。
    this.unlock = () => this.#unlock();
    for (const type of ['pointerdown', 'keydown']) this.root?.addEventListener?.(type, this.unlock);
  }

  toggle() {
    this.enabled = !this.enabled;
    savePreference(this.enabled);
    return this.enabled;
  }

  /** 每帧调用：active 表示当前停留在开始界面。 */
  tick(active) {
    if (!this.rig) return;
    const { ac, bus } = this.rig;
    const wanted = active && this.enabled;
    if (wanted !== this.playing) {
      this.playing = wanted;
      bus.gain.cancelScheduledValues(ac.currentTime);
      bus.gain.setTargetAtTime(wanted ? VOLUME : 0, ac.currentTime, FADE_SECONDS / 3);
      if (wanted) this.step = 0;
    }
    if (!wanted) return;
    // 首次播放或切到后台再回来时，从当前时刻接着排。
    if (this.nextAt < ac.currentTime) this.nextAt = ac.currentTime + 0.05;
    while (this.nextAt < ac.currentTime + LOOKAHEAD_SECONDS) {
      scheduleStep(this.rig, this.step, this.nextAt);
      this.step += 1;
      this.nextAt += STEP_SECONDS;
    }
  }

  destroy() {
    this.#stopListening();
    this.rig?.ac.close?.();
    this.rig = null;
  }

  #unlock() {
    const AudioCtx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (typeof AudioCtx !== 'function') return;
    this.rig ??= createMusicRig(new AudioCtx());
    // Esc 等按键不算有效操作，真正开始播放后才停止监听。
    this.rig.ac.resume().then(() => this.#stopListening(), () => {});
  }

  #stopListening() {
    for (const type of ['pointerdown', 'keydown']) this.root?.removeEventListener?.(type, this.unlock);
  }
}
