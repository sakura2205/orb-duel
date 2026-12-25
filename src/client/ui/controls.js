import { PLAYBACK_RATE_MAX, PLAYBACK_RATE_MIN, PLAYBACK_RATE_STEP } from '../../config/constants.js';

const SOUND_ON_WAVE_PATH = 'M16 8q4 4 0 8M19 5q7 7 0 14';
const SOUND_OFF_WAVE_PATH = 'M16 10l5 5m0-5-5 5';

const INTERACTIVE_TAGS = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'A']);
const INTERACTIVE_ROLES = new Set(['button', 'link', 'textbox', 'slider']);

function isInteractiveElement(el) {
  if (!el) return false;
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (INTERACTIVE_TAGS.has(tag)) return true;
  if (el.isContentEditable) return true;
  const role = el.getAttribute?.('role');
  if (role && INTERACTIVE_ROLES.has(role)) return true;
  const ancestor = el.closest?.('button, input, select, textarea, a, [role="button"]');
  return Boolean(ancestor);
}

function ensureAriaLabel(el, label) {
  if (!el) return;
  const current = el.getAttribute?.('aria-label');
  if (!current) el.setAttribute?.('aria-label', label);
}

export function bindAppControls({
  root = globalThis.document,
  onTogglePlay,
  onReset,
  onOpenPicker,
  onOpenMaps,
  onOpenSettings,
  onOpenRules,
  onOpenMenu,
  onRematch,
  onRateChange,
  onToggleSound,
  onToggleMusic,
  onMotionChange,
  initialRate = 1,
  initialSoundEnabled = true,
  initialMusicEnabled = false,
} = {}) {
  const byId = (id) => root?.getElementById?.(id) ?? null;

  const soundBtn = byId('sound');
  const fullBtn = byId('full');
  const fullToggle = byId('full-toggle');
  const helpBtn = byId('help');
  const menuBtn = byId('menu');
  const soundToggle = byId('sound-toggle');
  const musicBtn = byId('title-music');
  const musicToggle = byId('music-toggle');
  const resetBtn = byId('reset');
  const rematchBtn = byId('rematch');
  const playBtn = byId('play');
  const arenaEl = byId('arena');
  const pickerBtn = byId('settings');
  const mapsBtn = byId('picker-maps');
  const settingsBtn = byId('picker-settings');
  const rateEl = byId('rate');
  const rateValueEl = byId('rate-value');
  const motionEl = byId('motion');

  ensureAriaLabel(soundBtn, '音效');
  ensureAriaLabel(fullBtn, '全屏');
  ensureAriaLabel(helpBtn, '本场说明');
  ensureAriaLabel(menuBtn, '菜单');
  ensureAriaLabel(resetBtn, '重新开始');
  ensureAriaLabel(rematchBtn, '再来一局');

  for (const svg of root?.querySelectorAll?.('header svg, button svg') ?? []) {
    svg.setAttribute?.('aria-hidden', 'true');
  }

  const closeButtons = Array.from(root?.querySelectorAll?.('[data-close]') ?? []);
  for (const el of closeButtons) {
    el.onclick = () => el.closest?.('dialog')?.close?.();
  }

  if (playBtn) playBtn.onclick = () => onTogglePlay?.();
  if (arenaEl) arenaEl.onclick = () => onTogglePlay?.();
  if (resetBtn) resetBtn.onclick = () => {
    onReset?.();
    resetBtn.blur?.();
  };
  if (rematchBtn) rematchBtn.onclick = () => {
    onRematch?.();
    rematchBtn.blur?.();
  };
  if (pickerBtn) pickerBtn.onclick = () => onOpenPicker?.();
  if (mapsBtn) mapsBtn.onclick = () => onOpenMaps?.();
  if (settingsBtn) settingsBtn.onclick = () => onOpenSettings?.();
  if (helpBtn) helpBtn.onclick = () => onOpenRules?.();
  if (menuBtn) menuBtn.onclick = () => onOpenMenu?.();

  function syncRate(rate) {
    if (rateEl) rateEl.value = String(rate);
    if (rateValueEl) rateValueEl.textContent = `${rate.toFixed(1)}×`;
  }

  if (rateEl) {
    rateEl.min = String(PLAYBACK_RATE_MIN);
    rateEl.max = String(PLAYBACK_RATE_MAX);
    rateEl.step = String(PLAYBACK_RATE_STEP);
    rateEl.oninput = () => onRateChange?.(Number(rateEl.value));
    // 拖完即交还焦点，空格仍能暂停；键盘调速不受影响。
    rateEl.onpointerup = () => rateEl.blur?.();
  }
  syncRate(initialRate);

  function syncSound(enabled) {
    const on = Boolean(enabled);
    const wave = byId('wave');
    wave?.setAttribute?.('d', on ? SOUND_ON_WAVE_PATH : SOUND_OFF_WAVE_PATH);
    soundBtn?.setAttribute?.('aria-pressed', String(on));
    if (soundToggle) soundToggle.checked = on;
  }

  function toggleSound() {
    const enabled = onToggleSound?.();
    if (enabled !== undefined) syncSound(enabled);
  }

  if (soundBtn) {
    soundBtn.onclick = () => {
      toggleSound();
      soundBtn.blur?.();
    };
  }
  if (soundToggle) soundToggle.onchange = toggleSound;
  syncSound(initialSoundEnabled);

  function syncMusic(enabled) {
    musicBtn?.setAttribute?.('aria-pressed', String(enabled));
    if (musicToggle) musicToggle.checked = enabled;
  }

  const toggleMusic = () => syncMusic(Boolean(onToggleMusic?.()));
  if (musicBtn) musicBtn.onclick = toggleMusic;
  if (musicToggle) musicToggle.onchange = toggleMusic;
  syncMusic(initialMusicEnabled);

  const canFullscreen =
    root?.fullscreenEnabled !== false &&
    typeof root?.documentElement?.requestFullscreen === 'function';

  function syncFullscreen() {
    if (fullToggle) fullToggle.checked = Boolean(root?.fullscreenElement);
  }

  async function toggleFullscreen() {
    try {
      if (root?.fullscreenElement) await root.exitFullscreen?.();
      else if (canFullscreen) await root.documentElement.requestFullscreen();
    } catch {
      // 浏览器可能拒绝全屏请求，下面按实际状态还原开关。
    }
    syncFullscreen();
  }

  if (fullBtn) {
    fullBtn.onclick = () => {
      fullBtn.blur?.();
      toggleFullscreen();
    };
  }
  if (fullToggle) {
    fullToggle.disabled = !canFullscreen;
    fullToggle.onchange = toggleFullscreen;
  }
  // Esc 或 F11 退出全屏时也要同步开关。
  root?.addEventListener?.('fullscreenchange', syncFullscreen);
  syncFullscreen();

  const reducedMotion = Boolean(
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
  );
  if (motionEl) {
    if (reducedMotion) {
      motionEl.checked = false;
    } else if (motionEl.checked === undefined) {
      motionEl.checked = true;
    }
    motionEl.onchange = () => {
      onMotionChange?.(Boolean(motionEl.checked));
    };
    onMotionChange?.(Boolean(motionEl.checked));
  } else {
    onMotionChange?.(!reducedMotion);
  }

  const onKeyDown = (e) => {
    if (!e || (e.code !== 'Space' && e.key !== 'Escape')) return;
    if (root?.querySelector?.('dialog[open]')) return;
    if (e.key === 'Escape') {
      // 拦下默认行为，免得同一次按键又把刚打开的菜单关掉。
      e.preventDefault?.();
      if (!e.repeat) onOpenMenu?.();
      return;
    }
    if (isInteractiveElement(e.target) || isInteractiveElement(root?.activeElement)) return;
    e.preventDefault?.();
    if (!e.repeat) {
      onTogglePlay?.();
    }
  };

  let usesListener = false;
  if (typeof root?.addEventListener === 'function') {
    root.addEventListener('keydown', onKeyDown);
    usesListener = true;
  } else if (root) {
    root.onkeydown = onKeyDown;
  }

  function dispose() {
    if (usesListener) {
      root?.removeEventListener?.('keydown', onKeyDown);
    } else if (root && root.onkeydown === onKeyDown) {
      root.onkeydown = null;
    }

    if (playBtn) playBtn.onclick = null;
    if (arenaEl) arenaEl.onclick = null;
    if (resetBtn) resetBtn.onclick = null;
    if (pickerBtn) pickerBtn.onclick = null;
    if (mapsBtn) mapsBtn.onclick = null;
    if (settingsBtn) settingsBtn.onclick = null;
    if (helpBtn) helpBtn.onclick = null;
    if (menuBtn) menuBtn.onclick = null;
    if (rematchBtn) rematchBtn.onclick = null;
    if (musicBtn) musicBtn.onclick = null;
    if (musicToggle) musicToggle.onchange = null;
    if (soundToggle) soundToggle.onchange = null;
    if (soundBtn) soundBtn.onclick = null;
    if (fullBtn) fullBtn.onclick = null;
    if (fullToggle) fullToggle.onchange = null;
    root?.removeEventListener?.('fullscreenchange', syncFullscreen);
    if (motionEl) motionEl.onchange = null;
    for (const el of closeButtons) el.onclick = null;
    if (rateEl) {
      rateEl.oninput = null;
      rateEl.onpointerup = null;
    }
  }

  return { syncSound, syncRate, dispose };
}
