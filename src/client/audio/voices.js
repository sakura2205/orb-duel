// 角色音效的积木：每个音是一段滑音，由 AudioConsumer 实时合成，不使用音频文件。

/** 从 from 滑到 to（Hz），持续 len 秒，delay 秒后响起。 */
export function tone(from, to, len, vol, type = 'sine', delay = 0) {
  return Object.freeze({ from, to, len, vol, type, delay });
}

/** 带通噪声：风声、碎裂、爆炸和各种摩擦声。 */
export function noise(from, to, len, vol, delay = 0) {
  return tone(from, to, len, vol, 'noise', delay);
}

/** 依次响起的一串音，相邻两音间隔 step 秒。 */
export function chime(pitches, { step, len, vol, type = 'sine', delay = 0 }) {
  return pitches.map((hz, i) => tone(hz, hz, len, vol, type, delay + i * step));
}
