// Web Audio 协议事件音频消费者（懒初始化 + 软限幅压缩器 + 复音上限 + 事件节流，严禁反向调用震屏/反馈）。
import { EVENT_TYPES } from '../../protocol/events.js';

const SWORD_TRIANGLE_FROM = [940, 420, 1580, 1280];
const SWORD_TRIANGLE_TO = [680, 190, 1300, 115];

/** 同一事件按动作、命中种类等细分成不同声音。 */
function variantOf(e) {
  return e.action ?? e.mixKind ?? e.kind ?? e.entityKind ?? null;
}

/** 汇总全部角色插件声明的技能音效：事件名或「事件名:细分」→ 一组音。 */
function collectSkillSounds(registry) {
  return new Map((registry?.list?.() ?? []).flatMap((plugin) => Object.entries(plugin.audioProfile?.skills ?? {})));
}

function nowMs() {
  if (typeof globalThis.performance?.now === 'function') return globalThis.performance.now();
  return Date.now();
}

export class AudioConsumer {
  constructor({ registry = null, maxPolyphony = 24, throttleMs = 40 } = {}) {
    this._registry = registry;
    this._skillSounds = collectSkillSounds(registry);
    this._maxPolyphony = maxPolyphony;
    this._throttleMs = throttleMs;
    this._enabled = true;
    this._ac = null;
    this._bus = null;
    this._limiter = null;
    this._noise = null;
    this._activeVoices = 0;
    this._throttleMap = new Map();
  }

  unlock() {
    const AudioCtx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!this._enabled || typeof AudioCtx !== 'function') return false;
    if (!this._ac) {
      const ac = new AudioCtx();
      const bus = ac.createGain();
      bus.gain.value = 0.68;
      if (typeof ac.createDynamicsCompressor === 'function') {
        const limiter = ac.createDynamicsCompressor();
        limiter.threshold.value = -12;
        limiter.knee.value = 18;
        limiter.ratio.value = 8;
        limiter.attack.value = 0.003;
        limiter.release.value = 0.12;
        bus.connect(limiter);
        limiter.connect(ac.destination);
        this._limiter = limiter;
      } else {
        bus.connect(ac.destination);
      }

      const noise = ac.createBuffer(1, Math.ceil(ac.sampleRate * 0.4), ac.sampleRate);
      const buf = noise.getChannelData(0);
      let s = 57;
      for (let i = 0; i < buf.length; i++) {
        s = (s * 16807) % 2147483647;
        buf[i] = s / 1073741824 - 1;
      }
      this._ac = ac;
      this._bus = bus;
      this._noise = noise;
    }
    this._ac.resume?.().catch?.(() => {});
    if (this._bus) this._bus.gain.value = 0.68;
    return true;
  }

  toggleSound() {
    this._enabled = !this._enabled;
    if (this._enabled) {
      this.unlock();
    } else if (this._bus) {
      this._bus.gain.value = 0;
    }
    return this._enabled;
  }

  isEnabled() {
    return this._enabled;
  }

  playToggleChime() {
    this.note(530, 790, 0.18, 0.12);
  }

  /** 抽人转轮停下一格，越往后音越高。 */
  playReelStop(order) {
    const pitch = 392 * 2 ** (order / 6);
    this.note(pitch, pitch, 0.12, 0.12, 'square');
    this.note(1800, 500, 0.06, 0.1, 'noise');
  }

  note(from, to, len, vol, type = 'sine', delay = 0) {
    if (!this._enabled || !this._ac || !this._bus) return false;
    if (this._activeVoices >= this._maxPolyphony) return false;

    const safeFrom = Math.max(1, Number(from) || 220);
    const safeTo = Math.max(1, Number(to) || 220);
    const safeLen = Math.max(0.01, Number(len) || 0.1);
    const safeVol = Math.max(0.0002, Number(vol) || 0.08);
    const t = this._ac.currentTime + Math.max(0, Number(delay) || 0);
    const g = this._ac.createGain();
    let src;
    let pitch;

    if (type === 'noise') {
      src = this._ac.createBufferSource();
      src.buffer = this._noise;
      const filter = this._ac.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 0.82;
      src.connect(filter);
      filter.connect(g);
      pitch = filter.frequency;
    } else {
      src = this._ac.createOscillator();
      src.type = type;
      pitch = src.frequency;
      src.connect(g);
    }

    pitch.setValueAtTime(safeFrom, t);
    pitch.exponentialRampToValueAtTime(safeTo, t + safeLen);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(safeVol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + safeLen);
    g.connect(this._bus);

    this._activeVoices += 1;
    src.onended = () => {
      this._activeVoices = Math.max(0, this._activeVoices - 1);
    };
    src.start(t);
    src.stop(t + safeLen + 0.01);
    return true;
  }

  _shouldThrottle(type, ballId) {
    const key = `${type}:${ballId ?? 'global'}`;
    const t = nowMs();
    const prev = this._throttleMap.get(key);
    if (prev !== undefined && t - prev < this._throttleMs) return true;
    if (this._throttleMap.size > 1024) this._throttleMap.clear();
    this._throttleMap.set(key, t);
    return false;
  }

  _playBounce(roleKey, stacks = 0) {
    for (const spec of this._registry?.getAudioProfile?.(roleKey)?.bounce ?? []) {
      const capped = Math.min(stacks, spec.stackCap ?? stacks);
      const from = spec.from + capped * (spec.stackScaleFrom ?? 0);
      const to = spec.to + capped * (spec.stackScaleTo ?? 0);
      this.note(from, to, spec.len, spec.vol, spec.type, spec.delay);
    }
  }

  _playSkill(e) {
    const voices = this._skillSounds.get(`${e.type}:${variantOf(e)}`) ?? this._skillSounds.get(e.type) ?? [];
    for (const { from, to, len, vol, type, delay } of voices) this.note(from, to, len, vol, type, delay);
  }

  consume(events, snapshot) {
    if (!this._enabled || !this._ac || !Array.isArray(events) || events.length === 0) return;

    for (const e of events) {
      if (!e || typeof e.type !== 'string') continue;
      const keyBallId = e.ballId ?? e.sourceId ?? e.targetId ?? e.aId ?? null;
      if (e.type === EVENT_TYPES.BREW_THROW && e.mixed) continue;
      // 固定节拍按模拟 tick 触发，批量步进和倍速播放也不能吞掉相邻音符。
      const scheduled = e.type === EVENT_TYPES.DICE_VOLLEY || e.type === EVENT_TYPES.TIME_TICK;
      const key = `${e.type}:${variantOf(e)}`;
      if (!scheduled && this._shouldThrottle(key, keyBallId)) continue;

      switch (e.type) {
        case EVENT_TYPES.WALL_BOUNCE:
          this._playBounce(e.roleKey, e.stacks ?? 0);
          break;

        case EVENT_TYPES.ITEM_PICKUP:
          this.note(660, 990, 0.12, 0.1, 'triangle');
          this.note(990, 1480, 0.2, 0.09, 'triangle', 0.08);
          break;

        case EVENT_TYPES.TERRAIN_WARP:
          this.note(420, 1180, 0.16, 0.07, 'sine');
          break;

        case EVENT_TYPES.SHIELD_BLOCK:
          this.note(390, 205, 0.16, 0.1, 'triangle');
          break;

        case EVENT_TYPES.COLLISION_CHIP:
          this.note(260, 95, 0.1, 0.13, 'triangle');
          this.note(1500, 420, 0.06, 0.08, 'noise');
          break;

        case EVENT_TYPES.BALL_ENTERED:
          this.note(392, 392, 0.09, 0.1, 'square');
          this.note(587, 587, 0.16, 0.1, 'square', 0.09);
          break;

        case EVENT_TYPES.SHIELD_BREAK:
        case EVENT_TYPES.BALL_ELIMINATED:
          this.note(2400, 90, 0.33, 0.24, 'noise');
          break;

        case EVENT_TYPES.SWORD_SLASH: {
          const level = Math.max(0, Math.min(3, e.tier | 0));
          this.note(5200, 340, 0.21, 0.32, 'noise');
          this.note(
            SWORD_TRIANGLE_FROM[level],
            SWORD_TRIANGLE_TO[level],
            0.25 + level * 0.1,
            0.13,
            'triangle',
            0.025,
          );
          this.note(185, 44, 0.23, 0.19 + level * 0.04, 'sine', 0.025);
          if (level === 2) this.note(2310, 2110, 0.48, 0.07, 'sine', 0.05);
          if (level === 3) {
            this.note(170, 1040, 0.18, 0.14, 'triangle');
            this.note(880, 96, 0.55, 0.16, 'sine', 0.09);
          }
          break;
        }

        case EVENT_TYPES.VAMPIRE_DRAIN:
          if (e.isInitial) {
            this.note(3900, 490, 0.13, 0.32, 'noise');
            this.note(300, 55, 0.28, 0.22, 'triangle');
          }
          this.note(115, 49, 0.35, 0.25);
          this.note(91, 56, 0.25, 0.18, 'sine', 0.14);
          this.note(260, 780, 0.32, 0.085, 'triangle', 0.035);
          this.note(480, 1750, 0.3, 0.1, 'noise');
          break;

        case EVENT_TYPES.PORTAL_OPEN:
          this.note(498, 996, 0.29, 0.11);
          this.note(749, 1498, 0.28, 0.065, 'sine', 0.07);
          break;

        case EVENT_TYPES.PORTAL_WARP:
          this.note(160, 1500, 0.22, 0.12, 'triangle');
          this.note(1660, 145, 0.38, 0.13, 'sine', 0.06);
          break;

        case EVENT_TYPES.SHIELD_BASH:
          this.note(160, 46, 0.24, 0.25, 'triangle');
          this.note(1100, 160, 0.12, 0.16, 'noise');
          break;

        case EVENT_TYPES.GARDEN_SEED:
          this.note(510, 840, 0.17, 0.075, 'sine');
          break;

        case EVENT_TYPES.GARDEN_THORN_HIT:
          this.note(3200, 350, 0.16, 0.18, 'noise');
          this.note(784, 988, 0.27, 0.11);
          this.note(1175, 1318, 0.32, 0.07, 'sine', 0.08);
          break;

        case EVENT_TYPES.FROST_LANCE:
          this.note(620, 1680, 0.25, 0.085);
          this.note(1240, 2440, 0.28, 0.045);
          break;

        case EVENT_TYPES.FROST_CHILL:
          this.note(1380, 1040, 0.22, 0.1);
          break;

        case EVENT_TYPES.FROST_FREEZE:
          this.note(2150, 280, 0.3, 0.15, 'noise');
          break;

        case EVENT_TYPES.FROST_SHATTER:
          this.note(3600, 340, 0.32, 0.23, 'noise');
          this.note(1330, 580, 0.28, 0.13, 'triangle');
          break;

        case EVENT_TYPES.LIGHTNING_STRIKE:
          this.note(4600, 240, 0.25, 0.32, 'noise');
          this.note(184, 38, 0.38, 0.28, 'triangle');
          this.note(1320, 90, 0.18, 0.12, 'sawtooth');
          break;

        case EVENT_TYPES.LIGHTNING_SPARK_TRANSFER:
          this.note(1540, 490, 0.13, 0.1);
          break;

        case EVENT_TYPES.LIGHTNING_SPARK_DETONATE:
          this.note(3100, 180, 0.18, 0.2, 'noise');
          break;

        case EVENT_TYPES.CHARM_CAST:
          this.note(523, 659, 0.21, 0.09);
          this.note(659, 784, 0.2, 0.1, 'sine', 0.09);
          this.note(784, 1046, 0.27, 0.085, 'sine', 0.18);
          break;

        case EVENT_TYPES.CHARM_HEARTBREAK:
          this.note(920, 260, 0.23, 0.12, 'triangle');
          this.note(210, 60, 0.32, 0.21);
          this.note(1800, 340, 0.16, 0.11, 'noise');
          break;

        case EVENT_TYPES.GRAVITY_WELL_SPAWN:
          this.note(180, 46, 1.25, 0.19, 'triangle');
          this.note(520, 82, 0.36, 0.17, 'noise');
          break;

        case EVENT_TYPES.GRAVITY_WELL_COLLAPSE:
          this.note(96, 35, 0.38, 0.27);
          this.note(1700, 90, 0.32, 0.25, 'noise');
          break;

        case EVENT_TYPES.WIND_GUST_BURST:
          this.note(370, 3200, 0.34, 0.23, 'noise');
          this.note(1220, 145, 0.35, 0.14, 'noise', 0.13);
          this.note(250, 100, 0.32, 0.09, 'sine');
          break;

        case EVENT_TYPES.WIND_WALL_SLAM:
          this.note(195, 54, 0.22, 0.21, 'triangle');
          this.note(3000, 420, 0.17, 0.18, 'noise');
          break;

        case EVENT_TYPES.ROCK_DROP:
          this.note(320, 72, 0.3, 0.16, 'triangle');
          this.note(290, 1800, 0.33, 0.18, 'noise');
          break;

        case EVENT_TYPES.ROCK_IMPACT:
          this.note(130, 32, 0.34, 0.3, 'sine');
          this.note(1350, 84, 0.36, 0.32, 'noise');
          break;

        case EVENT_TYPES.ROCK_AFTERSHOCK:
          this.note(160, 45, 0.3, 0.22, 'triangle');
          break;

        case EVENT_TYPES.MAGNET_LAUNCH:
          this.note(280, 1780, 0.25, 0.12, 'triangle');
          this.note(3800, 620, 0.26, 0.15, 'noise');
          break;

        case EVENT_TYPES.MAGNET_TURNAROUND:
          this.note(1440, 340, 0.22, 0.07);
          break;

        case EVENT_TYPES.MAGNET_CATCH:
          this.note(740, 1240, 0.14, 0.075);
          break;

        case EVENT_TYPES.TIME_TICK:
          this.note(1260, 810, 0.07, 0.09, 'triangle');
          break;

        case EVENT_TYPES.HEAL:
          if (e.sourceKind === 'time_rewind') this.note(540, 1080, 0.28, 0.11, 'sine');
          break;

        case EVENT_TYPES.TIME_MARK:
          this.note(880, 880, 0.44, 0.095);
          this.note(1320, 1320, 0.42, 0.06, 'sine', 0.06);
          break;

        case EVENT_TYPES.TIME_REWIND:
          this.note(2100, 230, 0.3, 0.2, 'noise');
          this.note(970, 250, 0.37, 0.15, 'triangle');
          this.note(660, 660, 0.54, 0.07, 'sine', 0.09);
          if (e.selfHeal > 0) this.note(540, 1080, 0.28, 0.11, 'sine');
          break;

        case EVENT_TYPES.DICE_VOLLEY:
          this.note(880 * 2 ** (e.round / 4), 1760, 0.21, 0.13, 'sine');
          break;

        case EVENT_TYPES.DICE_JACKPOT:
          for (let i = 0; i < 6; i++) {
            this.note(440 * 2 ** (i / 5), 880, 0.23, 0.16, 'triangle', i * 0.11);
          }
          break;

        case EVENT_TYPES.SKILL_HIT:
          if (e.kind === 'portal_beam') {
            this.note(1050, 74, 0.32, 0.21, 'triangle');
          } else if (e.kind === 'magnet_outbound') {
            this.note(1170, 590, 0.19, 0.1, 'triangle');
            this.note(4100, 1200, 0.12, 0.18, 'noise');
          } else if (e.kind === 'magnet_return') {
            this.note(1880, 590, 0.19, 0.1, 'triangle');
            this.note(4100, 1200, 0.12, 0.18, 'noise');
          } else {
            this._playSkill(e);
          }
          break;

        default:
          this._playSkill(e);
          break;
      }
    }
  }
}
