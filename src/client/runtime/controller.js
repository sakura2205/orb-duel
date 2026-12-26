import {
  DEFAULT_ARENA_HEIGHT,
  DEFAULT_ARENA_WIDTH,
  DT,
  FRAME_DELTA_MAX_SEC,
  PLAYBACK_RATE_MAX,
  PLAYBACK_RATE_MIN,
  PREVIEW_ARENA_HEIGHT,
  PREVIEW_ARENA_WIDTH,
} from '../../config/constants.js';
import {
  COMMAND_TYPES,
  createConfigureCommand,
  createPauseCommand,
  createResetCommand,
  createResumeCommand,
  createStartCommand,
} from '../../protocol/commands.js';
import { BOSS_BY_KEY, SQUAD_FACTION } from '../../config/bosses.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { createVisualFlags } from '../design/visual-flags.js';
import { RoleVisualRegistry } from '../roles/index.js';
import { ClientVfxStore } from '../vfx/store.js';
import { AudioConsumer } from '../audio/consumer.js';
import { TitleMusic } from '../audio/title-music.js';
import { FeedbackConsumer } from '../feedback/consumer.js';
import { resolveArena } from '../../config/custom-map.js';
import { ArenaViewport } from '../render/viewport.js';
import { SpriteCache } from '../render/sprites.js';
import { ArenaRenderer } from '../render/scene.js';
import { LivePortrait } from '../render/live-portrait.js';
import { PortraitCache } from '../render/portraits.js';
import { TitleBackdrop } from '../render/title-backdrop.js';
import { TitleFighters } from '../render/title-fighters.js';
import { HudView } from '../ui/hud.js';
import { MapRoomView } from '../ui/map-room.js';
import { BossSetupView } from '../ui/boss-setup.js';
import { MatchMenuView } from '../ui/match-menu.js';
import { PickerView } from '../ui/picker.js';
import { RulesView } from '../ui/rules.js';
import { SettingsView } from '../ui/settings.js';
import { RelayDrawView } from '../ui/relay-draw.js';
import { RelaySetupView } from '../ui/relay-setup.js';
import { TitleView } from '../ui/title.js';
import { bindAppControls } from '../ui/controls.js';
import { drawBrawlSeats, drawRelaySeats, drawSeats, pickRandomRoles } from './random-roster.js';

const DEFAULT_SEATS = Object.freeze([{ roleKey: 'sword' }, { roleKey: 'vampire' }]);

function nextBrowserSeed() {
  return (Math.random() * 0x7fffffff) >>> 0 || 1;
}

export class GameController {
  constructor({
    root = globalThis.document,
    seed,
    createEngine,
    listScenarios,
    createScenarioEngine,
    inspectMap,
    visualFlags,
    registry = RoleVisualRegistry,
    palette = ROLE_PALETTE,
    sprites,
    portraits,
  } = {}) {
    if (typeof createEngine !== 'function') {
      throw new TypeError('GameController requires a createEngine function');
    }

    this.root = root ?? globalThis.document ?? null;
    this.createEngine = createEngine;
    this.seed = seed;
    this.listScenarios = typeof listScenarios === 'function' ? listScenarios : () => [];
    this.createScenarioEngine =
      typeof createScenarioEngine === 'function' ? createScenarioEngine : null;
    this.visualFlags = createVisualFlags(visualFlags);
    this.registry = registry;
    this.palette = palette;
    this.sprites = sprites ?? new SpriteCache();
    this.portraits =
      portraits ??
      new PortraitCache({
        registry: this.registry,
        palette: this.palette,
        sprites: this.sprites,
        root: this.root,
      });

    this.rate = 1;
    this.motionEnabled = true;
    this.runningLoop = false;
    this.rafId = null;
    this.lastNow = 0;
    this.carry = 0;
    this.lastMode = null;
    /** 随机阵容的对局（乱斗、车轮战、BOSS 战）记下怎么再抽一局；自选阵容为 null。 */
    this.redraw = null;
    this.preview = null;
    this.destroyed = false;

    this.engine = this.createEngine({
      seed: this.seed ?? nextBrowserSeed(),
      width: DEFAULT_ARENA_WIDTH,
      height: DEFAULT_ARENA_HEIGHT,
      seats: DEFAULT_SEATS.map((seat) => ({ ...seat })),
    });

    this.mainVfx = new ClientVfxStore({
      palette: this.palette,
      visualFlags: this.visualFlags,
    });
    this.audio = new AudioConsumer({ registry: this.registry });
    this.music = new TitleMusic();
    this.feedback = new FeedbackConsumer({
      vfxStore: this.mainVfx,
      addShake: (power) => this.mainVfx.addShake?.(power),
      onShake: (power) => this.mainVfx.addShake?.(power),
    });

    const stageEl = this.root?.getElementById?.('stage') ?? null;
    const arenaCanvas = this.root?.getElementById?.('arena') ?? null;
    const arenaCtx = arenaCanvas?.getContext?.('2d') ?? null;

    this.viewport = new ArenaViewport({
      stage: stageEl,
      canvas: arenaCanvas,
    });
    this.mainRenderer = new ArenaRenderer({
      ctx: arenaCtx,
      canvas: arenaCanvas,
      registry: this.registry,
      palette: this.palette,
      sprites: this.sprites,
      visualFlags: this.visualFlags,
    });

    this.hud = new HudView({
      root: this.root,
      registry: this.registry,
      palette: this.palette,
      portraits: this.portraits,
    });
    this.rules = new RulesView({
      root: this.root,
      palette: this.palette,
    });
    this.settings = new SettingsView({ root: this.root });
    this.relay = new RelaySetupView({ root: this.root, onStart: (options) => this.#startRelay(options) });
    this.relayDraw = new RelayDrawView({
      root: this.root,
      portraits: this.portraits,
      onStop: (order) => this.audio.playReelStop(order),
    });
    this.boss = new BossSetupView({
      root: this.root,
      portraits: this.portraits,
      onRandom: (choice) => this.#startBossMatch(choice),
      onPick: ({ boss, size }) => this.picker.openSquad(pickRandomRoles(size), boss),
    });
    this.maps = new MapRoomView({ root: this.root, inspectMap });
    this.livePortrait = new LivePortrait({
      root: this.root,
      registry: this.registry,
      palette: this.palette,
      sprites: this.sprites,
    });
    this.picker = new PickerView({
      root: this.root,
      registry: this.registry,
      palette: this.palette,
      portraits: this.portraits,
      livePortrait: this.livePortrait,
      listScenarios: this.listScenarios,
      onOpenPreview: (roleKey, canvas, callbacks) =>
        this.#openPreview(roleKey, canvas, callbacks),
      onSelectStage: (stageIndex) => this.#selectPreviewStage(stageIndex),
      onReplayPreview: () => this.#replayPreview(),
      onClosePreview: () => this.#closePreview(),
      getMatchOptions: () => this.#getMatchOptions(),
      onApply: (command) => this.#applyConfig(command),
    });
    this.title = new TitleView({
      root: this.root,
      layers: [
        new TitleBackdrop(this.root?.getElementById?.('title-backdrop')),
        new TitleFighters({
          canvas: this.root?.getElementById?.('title-fighters'),
          registry: this.registry,
          palette: this.palette,
          sprites: this.sprites,
          pickPair: () => pickRandomRoles(2),
        }),
      ],
      actions: {
        continue: () => this.title.close(),
        start: () => this.#openPicker(),
        random: () => this.#startRandomBrawl(),
        relay: () => this.relay.open(),
        boss: () => this.boss.open(),
        codex: () => this.picker.openCodex(),
        maps: () => this.maps.open(),
        settings: () => this.settings.open(),
      },
    });
    this.menu = new MatchMenuView({
      root: this.root,
      actions: {
        random: () => this.#startRandomBrawl(),
        relay: () => this.relay.open(),
        boss: () => this.boss.open(),
        maps: () => this.maps.open(),
        settings: () => this.settings.open(),
        title: () => {
          this.menu.close();
          this.#openTitle();
        },
      },
    });

    this.controls = bindAppControls({
      root: this.root,
      onTogglePlay: () => this.togglePlay(),
      onReset: () => this.resetMatch(true),
      onRematch: () => this.redraw?.(),
      onOpenPicker: () => this.#changeRoster(),
      onOpenMaps: () => this.maps.open(),
      onOpenSettings: () => this.settings.open(),
      onOpenRules: () => this.rules.open(this.getSnapshot()),
      onOpenMenu: () => this.menu.open(),
      onRateChange: (rate) => this.setRate(rate),
      onToggleSound: () => this.#toggleSound(),
      onToggleMusic: () => this.music.toggle(),
      onMotionChange: (enabled) => this.#setMotion(enabled),
      initialRate: this.rate,
      initialSoundEnabled: this.audio.isEnabled?.() ?? true,
      initialMusicEnabled: this.music.enabled,
    });
  }

  start() {
    if (this.destroyed) return;
    this.#syncMainView(true);
    const { width, height } = this.getSnapshot();
    this.maps.setSize(width, height);
    this.#openTitle();
    this.viewport?.observe?.(() => {
      const snap = this.getSnapshot();
      if (!snap) return;
      this.viewport.fit?.(snap.width, snap.height);
      this.mainRenderer?.draw?.(snap, this.mainVfx, { motionEnabled: this.motionEnabled });
    });

    if (this.runningLoop) return;
    this.runningLoop = true;
    this.#scheduleFrame();
  }

  stop() {
    this.runningLoop = false;
    if (this.rafId != null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(this.rafId);
    }
    this.rafId = null;
    this.carry = 0;
  }

  getSnapshot() {
    return this.engine?.snapshot?.() ?? null;
  }

  getPreviewSnapshot() {
    return this.preview?.engine?.snapshot?.() ?? null;
  }

  setRate(rate) {
    const parsed = Number(rate);
    if (!Number.isFinite(parsed)) return;
    this.rate = Math.min(PLAYBACK_RATE_MAX, Math.max(PLAYBACK_RATE_MIN, parsed));
    this.controls?.syncRate?.(this.rate);
  }

  togglePlay() {
    const snap = this.getSnapshot();
    if (!snap) return;
    if (snap.mode === 'ended') {
      if (this.redraw) this.redraw();
      else this.resetMatch(true);
    } else if (snap.mode === 'running') {
      this.dispatch(createPauseCommand());
    } else if (snap.mode === 'paused') {
      this.dispatch(createResumeCommand());
    } else {
      this.dispatch(createStartCommand());
    }
  }

  resetMatch(autoStart = true) {
    this.dispatch(createResetCommand());
    if (autoStart) {
      this.dispatch(createStartCommand());
    }
    return this.getSnapshot();
  }

  dispatch(command) {
    if (!command || typeof command !== 'object') return this.getSnapshot();
    if (command.type === COMMAND_TYPES.CONFIGURE || command.type === COMMAND_TYPES.RESET) {
      command = { ...command, seed: command.seed ?? this.seed ?? nextBrowserSeed() };
    }

    const rebuild = command.type === COMMAND_TYPES.CONFIGURE || command.type === COMMAND_TYPES.RESET;
    if (command.type !== COMMAND_TYPES.STEP) this.carry = 0;
    if (command.type === COMMAND_TYPES.START || command.type === COMMAND_TYPES.RESUME) {
      this.audio?.unlock?.();
    }
    let result;
    if (command.type === COMMAND_TYPES.CONFIGURE && !this.engine?.dispatch && !this.engine?.configure) {
      const { width, height, seats, relay, boss, mapKey, customMap, items, seed } = command;
      this.engine = this.createEngine({ width, height, seats, relay, boss, mapKey, customMap, items, seed });
    } else {
      result = this.#sendToEngine(this.engine, command);
    }
    if (rebuild) this.mainVfx?.reset?.();
    this.#consumeMainEvents(this.#collectEvents(this.engine, result), result?.snapshot ?? this.getSnapshot());
    this.#syncMainView(rebuild);

    return this.getSnapshot();
  }

  tickFrame(now) {
    if (this.destroyed) return;
    const currentNow = typeof now === 'number' && Number.isFinite(now) ? now : this.lastNow;
    const rawDelta = Math.min(FRAME_DELTA_MAX_SEC, Math.max(0, (currentNow - this.lastNow) / 1000));
    this.lastNow = currentNow;

    const optionsDialog = this.root?.getElementById?.('options') ?? null;
    const optionsOpen = Boolean(optionsDialog?.open || this.picker?.isOpen);
    const openDialog = this.root?.querySelector?.('dialog[open]') ?? null;
    const anyDialogOpen = Boolean(openDialog || optionsOpen);

    if (!anyDialogOpen) {
      let snap = this.getSnapshot();
      if (snap) {
        if (snap.mode === 'running') {
          this.carry += rawDelta * this.rate;
          while (this.carry >= DT && snap.mode === 'running') {
            const events = this.#stepEngine(this.engine);
            this.carry -= DT;
            snap = this.getSnapshot();
            this.#consumeMainEvents(events, snap);
            this.mainVfx?.recordSnapshot?.(snap);
            if (!snap || snap.mode !== 'running') {
              this.carry = 0;
              break;
            }
          }
        }

        if (snap) {
          if (snap.mode !== this.lastMode) {
            this.#syncMode(snap.mode);
          }
          this.hud.update(snap);
          const visualDelta =
            snap.mode === 'running' || snap.mode === 'ended' ? rawDelta * this.rate : 0;
          this.mainVfx?.tick?.(visualDelta);
          this.mainRenderer?.draw?.(snap, this.mainVfx, { motionEnabled: this.motionEnabled });
        }
      }
    }

    if (optionsOpen) {
      if (this.preview) this.#tickPreview(currentNow);
      this.livePortrait.tick(currentNow);
    } else {
      this.title.tick(currentNow);
    }
    this.music.tick(this.title.isOpen);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stop();
    this.#closePreview();
    this.viewport?.disconnect?.();
    this.controls?.dispose?.();
    this.picker?.destroy?.();
    this.rules?.destroy?.();
    this.settings.destroy();
    this.relay.destroy();
    this.relayDraw.destroy();
    this.boss.destroy();
    this.maps.destroy();
    this.title.destroy();
    this.menu.destroy();
    this.music.destroy();
  }

  #scheduleFrame() {
    if (!this.runningLoop || this.destroyed) return;
    if (typeof globalThis.requestAnimationFrame !== 'function') return;
    this.rafId = globalThis.requestAnimationFrame((now) => {
      this.rafId = null;
      if (!this.runningLoop || this.destroyed) return;
      this.tickFrame(now);
      this.#scheduleFrame();
    });
  }

  #sendToEngine(engine, command) {
    if (!engine || !command) return undefined;
    if (typeof engine.dispatch === 'function') {
      return engine.dispatch(command);
    }
    switch (command.type) {
      case COMMAND_TYPES.CONFIGURE:
        return engine.configure?.({
          seed: command.seed,
          width: command.width,
          height: command.height,
          seats: command.seats,
          relay: command.relay,
          boss: command.boss,
          mapKey: command.mapKey,
          customMap: command.customMap,
          items: command.items,
        });
      case COMMAND_TYPES.START:
        return engine.start?.();
      case COMMAND_TYPES.PAUSE:
        return engine.pause?.();
      case COMMAND_TYPES.RESUME:
        return engine.resume?.();
      case COMMAND_TYPES.RESET:
        return engine.reset?.({ seed: command.seed });
      case COMMAND_TYPES.STEP:
        return engine.step?.(command.ticks ?? 1);
      case COMMAND_TYPES.LOAD_SCENARIO:
        return engine.loadScenario?.(command);
      default:
        return undefined;
    }
  }

  #collectEvents(engine, result) {
    const returned = Array.isArray(result) ? result : result?.events ?? [];
    const queued = engine.drainEvents?.() ?? [];
    return queued.length ? [...returned, ...queued] : returned;
  }

  #stepEngine(engine) {
    return this.#collectEvents(engine, engine.step(1));
  }

  #consumeMainEvents(events, snapshot) {
    if (!Array.isArray(events) || events.length === 0) return;
    this.mainVfx?.consume?.(events, snapshot);
    this.audio?.consume?.(events, snapshot);
    this.feedback?.consume?.(events, snapshot);
  }

  #syncMainView(rebuildRoster) {
    const snap = this.getSnapshot();
    if (!snap) return;
    if (rebuildRoster) {
      this.hud.renderRoster(snap);
      this.viewport?.fit?.(snap.width, snap.height);
      // 非矩形场地的边线画在画布里，去掉矩形边框
      this.viewport?.canvas?.classList?.toggle('shaped', resolveArena(snap).outline.length > 0);
    }
    this.#syncMode(snap.mode);
    this.hud.update(snap);
    this.mainVfx?.recordSnapshot?.(snap);
    this.mainRenderer?.draw?.(snap, this.mainVfx, { motionEnabled: this.motionEnabled });
  }

  #syncMode(mode) {
    this.lastMode = mode;
    this.hud.updatePlayButton(mode);
    // 对局结束后主按钮本身就是「再来一局」，不重复显示。
    const rematch = this.root?.getElementById?.('rematch');
    if (rematch) rematch.hidden = !this.redraw || mode === 'ended';
  }

  #openPicker() {
    const snap = this.getSnapshot();
    if (!snap) return;
    this.picker.open(snap);
  }

  /** 对战中换人：BOSS 战继续挑战同一个 BOSS，其余回到普通选角。 */
  #changeRoster() {
    const { balls } = this.getSnapshot();
    const boss = balls.find((ball) => BOSS_BY_KEY[ball.roleKey]);
    if (!boss) {
      this.#openPicker();
      return;
    }
    this.picker.openSquad(balls.filter((ball) => ball.factionId === SQUAD_FACTION).map((ball) => ball.roleKey), boss.roleKey);
  }

  #openTitle() {
    const mode = this.getSnapshot()?.mode;
    this.title.open({ canContinue: mode === 'running' || mode === 'paused' });
  }

  /** 下一局的地图、场地尺寸与道具开关。 */
  #getMatchOptions() {
    return { ...this.maps.getMatchOptions(), ...this.settings.getMatchOptions() };
  }

  /** 按设置的人数范围随机抽人，立刻开打。 */
  #startRandomBrawl() {
    const seats = drawBrawlSeats(this.settings.getBrawlRange());
    this.#applyConfig(createConfigureCommand({ ...this.#getMatchOptions(), seats }), () => this.#startRandomBrawl());
  }

  /** 车轮战：每队随机抽人，转轮揭晓后按顺序轮流上场。 */
  #startRelay(options) {
    this.audio.unlock();
    this.relayDraw.play(() => drawRelaySeats(options), (seats) => this.#applyConfig(
      createConfigureCommand({ ...this.#getMatchOptions(), seats, relay: true }),
      () => this.#startRelay(options),
    ));
  }

  /** BOSS 战：随机抽 size 个挑战者，立刻开打。 */
  #startBossMatch({ boss, size }) {
    this.#applyConfig(
      createConfigureCommand({ ...this.#getMatchOptions(), seats: drawSeats(size), boss }),
      () => this.#startBossMatch({ boss, size }),
    );
  }

  #applyConfig(configureCommand, redraw = null) {
    this.redraw = redraw;
    this.title.close();
    this.menu.close();
    this.dispatch(configureCommand);
    this.dispatch(createStartCommand());
  }

  #toggleSound() {
    const enabled = Boolean(this.audio?.toggleSound?.());
    if (enabled) {
      this.audio?.playToggleChime?.();
    }
    return enabled;
  }

  #setMotion(enabled) {
    this.motionEnabled = Boolean(enabled);
    this.feedback?.setMotionEnabled?.(this.motionEnabled);
  }

  #openPreview(roleKey, canvas, callbacks = {}) {
    const scenarios = this.listScenarios(roleKey) ?? [];
    if (!scenarios.length || !canvas || !this.createScenarioEngine) {
      this.preview = null;
      return;
    }

    const ctx = canvas.getContext?.('2d') ?? null;
    if (ctx && canvas.width && canvas.height) {
      ctx.setTransform?.(
        canvas.width / PREVIEW_ARENA_WIDTH,
        0,
        0,
        canvas.height / PREVIEW_ARENA_HEIGHT,
        0,
        0,
      );
    }

    const vfxStore = new ClientVfxStore({
      palette: this.palette,
      visualFlags: this.visualFlags,
    });
    const renderer = new ArenaRenderer({
      ctx,
      canvas,
      registry: this.registry,
      palette: this.palette,
      sprites: this.sprites,
      visualFlags: this.visualFlags,
    });

    this.preview = {
      roleKey,
      scenarios,
      stageIndex: 0,
      auto: true,
      engine: null,
      renderer,
      vfxStore,
      lastNow: null,
      carry: 0,
      elapsedInStage: 0,
      callbacks,
    };

    this.#loadPreviewStage(0);
  }

  #loadPreviewStage(stageIndex) {
    const p = this.preview;
    if (!p || !p.scenarios.length || !this.createScenarioEngine) return;

    const count = p.scenarios.length;
    const idx = ((stageIndex % count) + count) % count;
    const scenario = p.scenarios[idx];

    p.stageIndex = idx;
    p.lastNow = null;
    p.carry = 0;
    p.elapsedInStage = 0;
    p.vfxStore?.reset?.();

    const engine = this.createScenarioEngine(scenario.id, {
      width: PREVIEW_ARENA_WIDTH,
      height: PREVIEW_ARENA_HEIGHT,
    });
    p.engine = engine;

    let snap = engine.snapshot();
    let started;
    if (snap?.mode === 'ready') {
      started = this.#sendToEngine(engine, createStartCommand());
      snap = started?.snapshot ?? engine.snapshot();
    }
    const initEvents = this.#collectEvents(engine, started);
    if (initEvents.length) p.vfxStore?.consume?.(initEvents, snap);

    p.callbacks?.onStage?.(idx, p.auto, scenario.tip ?? '');
    if (snap) {
      p.vfxStore?.recordSnapshot?.(snap);
      p.renderer?.draw?.(snap, p.vfxStore, { motionEnabled: false });
      const actor = snap.balls?.[0];
      if (actor) {
        p.callbacks?.onBadge?.(p.roleKey, actor.telemetry);
      }
    }
  }

  #selectPreviewStage(stageIndex) {
    if (!this.preview) return;
    this.preview.auto = stageIndex === null;
    this.#loadPreviewStage(stageIndex ?? this.preview.stageIndex);
  }

  #replayPreview() {
    if (!this.preview) return;
    this.#loadPreviewStage(this.preview.stageIndex);
  }

  #closePreview() {
    this.preview = null;
  }

  #tickPreview(now) {
    const p = this.preview;
    if (!p || !p.engine) return;

    const scenario = p.scenarios[p.stageIndex];
    const durationSec = scenario?.durationSec ?? scenario?.seconds ?? 3;
    let snap = p.engine.snapshot();

    if (!snap || p.elapsedInStage >= durationSec || snap.mode === 'ended') {
      const nextStage = p.auto ? (p.stageIndex + 1) % p.scenarios.length : p.stageIndex;
      this.#loadPreviewStage(nextStage);
      return;
    }

    const delta =
      p.lastNow === null
        ? 0
        : Math.min(FRAME_DELTA_MAX_SEC, Math.max(0, (now - p.lastNow) / 1000));
    p.lastNow = now;
    p.carry += delta;

    while (p.carry >= DT && snap.mode === 'running') {
      const events = this.#stepEngine(p.engine);
      p.carry -= DT;
      p.elapsedInStage += DT;
      snap = p.engine.snapshot();
      if (events.length > 0) {
        p.vfxStore?.consume?.(events, snap);
      }
      p.vfxStore?.recordSnapshot?.(snap);
      if (!snap || p.elapsedInStage >= durationSec || snap.mode === 'ended') {
        break;
      }
    }

    p.vfxStore?.tick?.(delta);
    if (snap) {
      p.renderer?.draw?.(snap, p.vfxStore, { motionEnabled: false });
      const actor = snap.balls?.[0];
      if (actor) {
        p.callbacks?.onBadge?.(p.roleKey, actor.telemetry);
      }
    }
  }
}
