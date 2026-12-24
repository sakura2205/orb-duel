import { PLAYBACK_RATES } from '../../config/constants.js';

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
  onOpenSettings,
  onOpenRules,
  onOpenTitle,
  onRateChange,
  onToggleSound,
  onMotionChange,
  initialRate = 1,
  initialSoundEnabled = true,
} = {}) {
  const byId = (id) => root?.getElementById?.(id) ?? null;

  const soundBtn = byId('sound');
  const fullBtn = byId('full');
  const helpBtn = byId('help');
  const homeBtn = byId('home');
  const soundToggle = byId('sound-toggle');
  const resetBtn = byId('reset');
  const playBtn = byId('play');
  const arenaEl = byId('arena');
  const pickerBtn = byId('settings');
  const settingsBtn = byId('picker-settings');
  const ratesEl = byId('rates');
  const motionEl = byId('motion');

  ensureAriaLabel(soundBtn, '音效');
  ensureAriaLabel(fullBtn, '全屏');
  ensureAriaLabel(helpBtn, '角色说明');
  ensureAriaLabel(homeBtn, '主菜单');
  ensureAriaLabel(resetBtn, '重新开始');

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
  if (pickerBtn) pickerBtn.onclick = () => onOpenPicker?.();
  if (settingsBtn) settingsBtn.onclick = () => onOpenSettings?.();
  if (helpBtn) helpBtn.onclick = () => onOpenRules?.();
  if (homeBtn) homeBtn.onclick = () => onOpenTitle?.();

  const rateButtons = Array.from(ratesEl?.children ?? []);
  function syncRate(rate) {
    rateButtons.forEach((btn, idx) => {
      const parsed = Number.parseFloat(btn.textContent);
      const btnRate = PLAYBACK_RATES.includes(parsed) ? parsed : PLAYBACK_RATES[idx];
      const active = btnRate === rate;
      btn.classList?.toggle?.('on', active);
      btn.setAttribute?.('aria-pressed', String(active));
    });
  }

  rateButtons.forEach((btn, idx) => {
    btn.onclick = () => {
      const parsed = Number.parseFloat(btn.textContent);
      const matched = PLAYBACK_RATES.includes(parsed) ? parsed : PLAYBACK_RATES[idx] ?? 1;
      syncRate(matched);
      onRateChange?.(matched);
      btn.blur?.();
    };
  });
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

  const canFullscreen =
    root?.fullscreenEnabled !== false &&
    typeof root?.documentElement?.requestFullscreen === 'function';

  if (fullBtn) {
    fullBtn.onclick = () => {
      fullBtn.blur?.();
      try {
        if (root?.fullscreenElement) {
          if (typeof root.exitFullscreen === 'function') {
            Promise.resolve(root.exitFullscreen()).catch(() => {});
          }
        } else if (canFullscreen) {
          Promise.resolve(root.documentElement.requestFullscreen()).catch(() => {});
        }
      } catch {
        // Ignore fullscreen rejection or unsupported environment errors.
      }
    };
  }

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
    if (!e || e.code !== 'Space') return;
    if (root?.querySelector?.('dialog[open]')) return;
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
    if (settingsBtn) settingsBtn.onclick = null;
    if (helpBtn) helpBtn.onclick = null;
    if (homeBtn) homeBtn.onclick = null;
    if (soundToggle) soundToggle.onchange = null;
    if (soundBtn) soundBtn.onclick = null;
    if (fullBtn) fullBtn.onclick = null;
    if (motionEl) motionEl.onchange = null;
    for (const el of closeButtons) el.onclick = null;
    for (const btn of rateButtons) btn.onclick = null;
  }

  return { syncSound, syncRate, dispose };
}
