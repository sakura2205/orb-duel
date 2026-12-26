// 协议事件震屏与触觉反馈消费者（完全独立于音频系统，震动注入 ClientVfxStore 供 L0 渲染）。
import { EVENT_TYPES } from '../../protocol/events.js';

/** 火山各动作的震感，未列出的不震。 */
const VOLCANO_IMPACT = Object.freeze({ erupt: 2, splash: 1, stream: 4, awaken: 7, rise: 3, quake: 7, crumble: 1 });

const EXPANSION_CAST_EVENTS = new Set([
  EVENT_TYPES.EMBER_LOOP_DETONATE,
  EVENT_TYPES.HIVE_SPAWN,
  EVENT_TYPES.MIRROR_SUMMON,
  EVENT_TYPES.MIRROR_SHATTER,
  EVENT_TYPES.DICE_ROLL,
  EVENT_TYPES.DICE_JACKPOT,
  EVENT_TYPES.PLAGUE_INFECT,
  EVENT_TYPES.PLAGUE_MUTATE,
  EVENT_TYPES.TIDE_WAVE,
  EVENT_TYPES.PUPPET_LINK,
  EVENT_TYPES.PUPPET_SNAP,
  EVENT_TYPES.SPLIT_DIVIDE,
  EVENT_TYPES.SPLIT_SHOOT,
  EVENT_TYPES.SPLIT_MERGE,
  EVENT_TYPES.RAGE_CHARGE,
  EVENT_TYPES.RAGE_SLASH,
  EVENT_TYPES.RAGE_UNDYING,
  EVENT_TYPES.BREW_THROW,
  EVENT_TYPES.BREW_MIX,
  EVENT_TYPES.BUILDER_WALL_PLACE,
  EVENT_TYPES.BUILDER_WALL_SHATTER,
  EVENT_TYPES.BUILDER_SIEGE_DETONATE,
  EVENT_TYPES.GHOST_PHASE,
  EVENT_TYPES.GHOST_WISP,
]);

export class FeedbackConsumer {
  constructor({ vfxStore = null, motionEnabled = true, vibrate } = {}) {
    this._vfxStore = vfxStore;
    this._motionEnabled = Boolean(motionEnabled);
    this._vibrate =
      vibrate ??
      ((ms) => {
        if (typeof globalThis.navigator?.vibrate === 'function') {
          globalThis.navigator.vibrate(ms);
        }
      });
  }

  setMotionEnabled(enabled) {
    this._motionEnabled = Boolean(enabled);
  }

  isMotionEnabled() {
    return this._motionEnabled;
  }

  impact(power) {
    if (!this._motionEnabled) return;
    const p = Number(power);
    if (!Number.isFinite(p) || p <= 0) return;
    this._vfxStore?.addShake?.(p);
    if (p >= 3) {
      try {
        this._vibrate(Math.round(p * 5));
      } catch {
        // 忽略受限环境下的触觉 API 异常。
      }
    }
  }

  consume(events, snapshot) {
    if (!this._motionEnabled || !Array.isArray(events) || events.length === 0) return;

    for (const e of events) {
      if (!e || typeof e.type !== 'string') continue;

      switch (e.type) {
        case EVENT_TYPES.COLLISION_CHIP:
          this.impact(2);
          break;

        case EVENT_TYPES.VAMPIRE_DRAIN:
          this.impact(e.isInitial ? 4 : 1.9);
          break;

        case EVENT_TYPES.SWORD_SLASH:
          this.impact(3 + (e.tier || 0) * 2);
          break;

        case EVENT_TYPES.SHIELD_BASH:
        case EVENT_TYPES.CHARM_HEARTBREAK:
        case EVENT_TYPES.ROCK_AFTERSHOCK:
          this.impact(4);
          break;

        case EVENT_TYPES.FROST_FREEZE:
        case EVENT_TYPES.LIGHTNING_SPARK_DETONATE:
        case EVENT_TYPES.GARDEN_THORN_HIT:
          this.impact(3);
          break;

        case EVENT_TYPES.HUNTER_HUNT:
          if (e.action === 'bite' || e.action === 'execute') this.impact(5);
          break;
        case EVENT_TYPES.STITCH_NEEDLE:
          if (e.action === 'cut') this.impact(3);
          break;
        case EVENT_TYPES.GLADIATOR_THROW:
          if (e.action === 'slam' || e.action === 'crash') this.impact(5);
          else if (e.action === 'throw') this.impact(3);
          break;
        case EVENT_TYPES.PARASITE_INFEST:
          if (e.action === 'burst') this.impact(5);
          break;
        case EVENT_TYPES.ORIGAMI_FOLD:
          if (e.action === 'tear') this.impact(6);
          else if (e.action === 'crush' || e.action === 'fold') this.impact(4);
          break;
        case EVENT_TYPES.BOMBER_BOMB:
          if (e.action === 'detonate') this.impact(6);
          else if (e.action === 'pass') this.impact(2);
          break;
        case EVENT_TYPES.CHEST_TRIGGER:
          if (e.action === 'bite') this.impact(4);
          else if (e.action === 'enrage') this.impact(3);
          break;
        case EVENT_TYPES.BUBBLE_POP:
          if (e.action === 'giant_pop') this.impact(5);
          else if (e.action === 'pop') this.impact(3);
          break;
        case EVENT_TYPES.MIMIC_COPY:
          if (e.action === 'copy') this.impact(2);
          break;
        case EVENT_TYPES.REFEREE_WHISTLE:
          if (e.action === 'red') this.impact(6);
          else if (e.action === 'yellow') this.impact(2);
          break;
        case EVENT_TYPES.ANGLER_HOOK:
          if (e.action === 'puffer_blast') this.impact(5);
          else if (e.action === 'bite') this.impact(4);
          break;
        case EVENT_TYPES.SHADE_SHADOW:
          if (e.action === 'backstab') this.impact(4);
          break;
        case EVENT_TYPES.LUX_LASER:
          if (e.action === 'fire') this.impact(5);
          break;
        case EVENT_TYPES.TETRO_DROP:
          if (e.action === 'land') this.impact(2);
          break;
        case EVENT_TYPES.SWEEPER_MINE:
          if (e.action === 'mine') this.impact(5);
          break;
        case EVENT_TYPES.FIREWORK_BURST:
          if (e.action === 'dud_blast') this.impact(5);
          else if (e.action !== 'launch') this.impact(2);
          break;
        case EVENT_TYPES.SNAKE_BODY:
          if (e.action === 'cut') this.impact(3);
          break;
        case EVENT_TYPES.CUE_SHOT:
          if (e.action === 'black') this.impact(5);
          else if (e.action !== 'rack') this.impact(2);
          break;
        case EVENT_TYPES.PAINT_SPLAT:
          if (e.action === 'dry') this.impact(4);
          break;
        case EVENT_TYPES.CHEF_COOK:
          if (e.action === 'boom') this.impact(5);
          else if (e.action === 'feast') this.impact(4);
          break;
        case EVENT_TYPES.DRUM_BEAT:
          if (e.action === 'beat') this.impact(2);
          break;
        case EVENT_TYPES.SNOW_ROLL:
          if (e.action === 'smash') this.impact(4);
          break;
        case EVENT_TYPES.WEATHER_SHIFT:
          if (e.action === 'bolt') this.impact(1);
          break;
        case EVENT_TYPES.TRAIN_RUN:
          if (e.action === 'crash') this.impact(5);
          break;
        case EVENT_TYPES.CAT_MOOD:
          if (e.action === 'smash_vase') this.impact(1);
          break;
        case EVENT_TYPES.DOLL_SPLIT:
          if (e.action === 'crack') this.impact(2);
          break;
        case EVENT_TYPES.FROG_LEAP:
          if (e.action === 'splash') this.impact(1);
          break;
        case EVENT_TYPES.SPIDER_WEB:
          if (e.action === 'snap') this.impact(3);
          break;
        case EVENT_TYPES.VOLCANO_ERUPT:
          this.impact(VOLCANO_IMPACT[e.action]);
          break;
        case EVENT_TYPES.SHIELD_BREAK:
        case EVENT_TYPES.FROST_SHATTER:
        case EVENT_TYPES.GRAVITY_WELL_COLLAPSE:
        case EVENT_TYPES.ROCK_IMPACT:
        case EVENT_TYPES.BALL_ELIMINATED:
          this.impact(6);
          break;

        case EVENT_TYPES.LIGHTNING_STRIKE:
        case EVENT_TYPES.WIND_WALL_SLAM:
        case EVENT_TYPES.TIME_REWIND:
          this.impact(5);
          break;

        case EVENT_TYPES.DEPLOYABLE_DESTROYED:
          if (e.entityKind === 'bee') this.impact(2);
          break;

        case EVENT_TYPES.AREA_BLAST:
          this.impact(e.impactPower ?? 4);
          break;

        case EVENT_TYPES.SKILL_HIT:
          if (e.kind === 'portal_beam') this.impact(5);
          else if (e.kind === 'magnet_outbound') this.impact(3);
          else if (e.kind === 'magnet_return') this.impact(4);
          else if (e.kind === 'ember_burn' || e.kind === 'wind_gust') this.impact(2);
          break;

        default:
          if (e.type === EVENT_TYPES.BREW_THROW && e.mixed) break;
          if (EXPANSION_CAST_EVENTS.has(e.type)) {
            const heavy =
              e.type === EVENT_TYPES.DICE_JACKPOT ||
              e.type === EVENT_TYPES.BUILDER_SIEGE_DETONATE ||
              e.type === EVENT_TYPES.EMBER_LOOP_DETONATE;
            this.impact(heavy ? 4 : 2);
          }
          break;
      }
    }
  }
}
