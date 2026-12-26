import test from 'node:test';
import assert from 'node:assert/strict';

import { ROLE_CATALOG } from '../../src/config/catalog.js';
import { EVENT_TYPES, createEvent, validateEvent } from '../../src/protocol/events.js';
import { ITEM_CATALOG } from '../../src/config/items.js';
import {
  ENTITY_COLLECTIONS,
  createBallSnapshot,
  createEntityRecord,
  createLinkRecord,
  createSnapshot,
} from '../../src/protocol/snapshot.js';
import { ROLE_PALETTE } from '../../src/client/design/palette.js';
import { DEFAULT_VISUAL_FLAGS, createVisualFlags } from '../../src/client/design/visual-flags.js';
import { RoleVisualRegistry } from '../../src/client/roles/index.js';
import { ClientVfxStore, MAX_PARTICLES } from '../../src/client/vfx/store.js';
import { AudioConsumer } from '../../src/client/audio/consumer.js';
import { FeedbackConsumer } from '../../src/client/feedback/consumer.js';
import { ArenaRenderer } from '../../src/client/render/scene.js';
import { label } from '../../src/client/render/primitives.js';
import { ArenaViewport } from '../../src/client/render/viewport.js';
import { PortraitCache } from '../../src/client/render/portraits.js';
import { SpriteCache } from '../../src/client/render/sprites.js';

function deepFreeze(obj) {
  if (obj && typeof obj === 'object') {
    Object.freeze(obj);
    for (const val of Object.values(obj)) deepFreeze(val);
  }
  return obj;
}

function createMockCanvasContext() {
  const calls = [];
  const gradient = { addColorStop: () => {} };
  const ctx = {
    canvas: { width: 1000, height: 520, style: {} },
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDashOffset: 0,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: '',
    shadowBlur: 0,
    _calls: calls,
    save: () => calls.push('save'),
    restore: () => calls.push('restore'),
    clearRect: (...a) => calls.push(['clearRect', ...a]),
    fillRect: () => {},
    strokeRect: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
    ellipse: () => {},
    quadraticCurveTo: () => {},
    bezierCurveTo: () => {},
    fill: () => {},
    stroke: () => {},
    translate: (...a) => calls.push(['translate', ...a]),
    rotate: () => {},
    scale: () => {},
    transform: () => {},
    setTransform: (...a) => calls.push(['setTransform', ...a]),
    setLineDash: () => {},
    fillText: () => {},
    strokeText: () => {},
    drawImage: () => {},
    createRadialGradient: () => gradient,
  };
  return ctx;
}

function createMockAudioContext() {
  const started = [];
  let currentTime = 1;
  const makeParam = () => ({
    value: 0,
    setValueAtTime: () => {},
    linearRampToValueAtTime: () => {},
    exponentialRampToValueAtTime: () => {},
  });
  class MockAudioContext {
    constructor() {
      this.sampleRate = 44100;
      this.destination = {};
      this.started = started;
    }
    get currentTime() {
      return currentTime;
    }
    advance(sec) {
      currentTime += sec;
    }
    resume() {
      return Promise.resolve();
    }
    createGain() {
      return { gain: makeParam(), connect: () => {} };
    }
    createDynamicsCompressor() {
      return {
        threshold: { value: 0 },
        knee: { value: 0 },
        ratio: { value: 0 },
        attack: { value: 0 },
        release: { value: 0 },
        connect: () => {},
      };
    }
    createBuffer(channels, length) {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    }
    createBiquadFilter() {
      return { type: 'bandpass', Q: { value: 1 }, frequency: makeParam(), connect: () => {} };
    }
    createBufferSource() {
      const node = {
        buffer: null,
        onended: null,
        connect: () => {},
        start: (t) => started.push({ kind: 'noise', t, node }),
        stop: () => {},
      };
      return node;
    }
    createOscillator() {
      const node = {
        type: 'sine',
        frequency: makeParam(),
        onended: null,
        connect: () => {},
        start: (t) => started.push({ kind: node.type, t, node }),
        stop: () => {},
      };
      return node;
    }
  }
  return { MockAudioContext, started };
}

function buildAll27BallsSnapshot(mode = 'running') {
  const telemetryByRole = {
    sword: { kind: 'sword', stacks: 12, attack: 52, tier: 2 },
    vampire: { kind: 'vampire', biting: true, targetSeconds: 2.4, bonusSeconds: 1, reserve: 3 },
    portal: { kind: 'portal', gateCount: 2, nextGateSeconds: 2 },
    shield: { kind: 'shield', shield: 12, bashDamage: 17 },
    garden: { kind: 'garden', plantCount: 2, sowTicksRemaining: 240, paused: false },
    frost: { kind: 'frost', lanceTicksRemaining: 180, chargingSlow: false },
    lightning: { kind: 'lightning', strikeTicksRemaining: 240 },
    charm: { kind: 'charm', castTicksRemaining: 300, paused: false },
    gravity: { kind: 'gravity', wellTicksRemaining: 420, chargingSlow: false },
    wind: { kind: 'wind', wakeTicksRemaining: 0 },
    rock: { kind: 'rock', dropTicksRemaining: 360, faultActive: true },
    magnet: { kind: 'magnet', bladeTicksRemaining: 0, discReturning: true, bladeReady: false },
    time: { kind: 'time', markTicksRemaining: 120, rewindTicksRemaining: 0, paused: false, pendingHeal: 8 },
    ember: { kind: 'ember', trailCount: 4 },
    hive: { kind: 'hive', beeCount: 2, hatchTicksRemaining: 240 },
    mirror: { kind: 'mirror', mirrorActive: true, castTicksRemaining: 180 },
    dice: { kind: 'dice', face: 6, rollTicksRemaining: 520, shield: 15 },
    plague: { kind: 'plague', infectedCount: 2, spreadTicksRemaining: 360 },
    tide: { kind: 'tide', flow: 1, waveCount: 1, surfTicks: 0 },
    puppet: { kind: 'puppet', castTicksRemaining: 360 },
    split: { kind: 'split', orbCount: 2, fissionTicksRemaining: 240 },
    rage: { kind: 'rage', bloodthirsting: true, dashTicksRemaining: 180, undyingTicksRemaining: 120 },
    brew: { kind: 'brew', reagentIndex: 1, throwTicksRemaining: 120 },
    builder: { kind: 'builder', wallCount: 2, siegeCollapsing: false, buildTicksRemaining: 240 },
    hunter: { kind: 'hunter', diveTicks: 0, castTicksRemaining: 500 },
    amber: { kind: 'amber', crystals: 2, stored: 1, castTicksRemaining: 220 },
    stitch: { kind: 'stitch', pins: 2, threads: 1, castTicksRemaining: 180 },
    gladiator: { kind: 'gladiator', stanceTicks: 120, spinning: false, castTicksRemaining: 300 },
    parasite: { kind: 'parasite', hosts: 1, larvae: 0, maxGrowthPct: 45 },
    origami: { kind: 'origami', folds: 1, warningTicks: 60, castTicksRemaining: 420 },
    bomber: { kind: 'bomber', bombTicks: 240, carrierId: 2, castTicksRemaining: 0 },
    chest: { kind: 'chest', chests: 2, enraged: 1, castTicksRemaining: 300 },
    bubble: { kind: 'bubble', bubbles: 2, giants: 1, castTicksRemaining: 240 },
    mimic: { kind: 'mimic', copiedKey: 'sword', copied: { kind: 'sword', stacks: 3, attack: 13, tier: 0 }, copyTicksRemaining: 360, castTicksRemaining: 120 },
    referee: { kind: 'referee', rule: 'no_wall', ruleTicksRemaining: 300, yellowCount: 1, castTicksRemaining: 300 },
    angler: { kind: 'angler', hookActive: true, hookTicks: 240, castTicksRemaining: 240 },
    shade: { kind: 'shade', stretchedCount: 1, backstabs: 2, castTicksRemaining: 0 },
    lux: { kind: 'lux', warningTicks: 30, bounces: 4, castTicksRemaining: 30 },
    tetro: { kind: 'tetro', pieces: 3, castTicksRemaining: 200 },
    sweeper: { kind: 'sweeper', minesLeft: 18, boardTicks: 600, castTicksRemaining: 0 },
    firework: { kind: 'firework', rockets: 2, duds: 1, castTicksRemaining: 200 },
    snake: { kind: 'snake', length: 9, beans: 7 },
    cue: { kind: 'cue', shots: 6, castTicksRemaining: 200 },
    paint: { kind: 'paint', fillPercent: 60, castTicksRemaining: 120 },
    chef: { kind: 'chef', ingredients: 2, cooking: false },
    drum: { kind: 'drum', combo: 3, castTicksRemaining: 60 },
    snow: { kind: 'snow', size: 6, piles: 3 },
    weather: { kind: 'weather', weather: 'storm', level: 3, castTicksRemaining: 240 },
    train: { kind: 'train', cars: 5, castTicksRemaining: 240 },
    cat: { kind: 'cat', mood: 'nap' },
    doll: { kind: 'doll', layers: 3, castTicksRemaining: 120 },
    frog: { kind: 'frog', chain: 2, airTicks: 30, castTicksRemaining: 240 },
    spider: { kind: 'spider', threads: 6, nets: 1 },
    ghost: { kind: 'ghost', phaseTicksRemaining: 180, castTicksRemaining: 0 },
  };

  const balls = ROLE_CATALOG.map((meta, idx) => {
    const id = idx + 1;
    const x = 60 + (idx % 5) * 210;
    const y = idx < 5 ? 50 : 120 + Math.floor(idx / 5) * 90; // 前 5 球 y < 76 测试头顶翻折槽位
    const status = {
      frozenTicks: idx === 5 ? 40 : 0,
      stasisTicks: idx === 22 ? 80 : 0,
      charmedTicks: idx === 7 ? 150 : 0,
      charmedById: idx === 7 ? 8 : null,
      invulnerableTicks: idx === 21 ? 120 : 0,
      phasedTicks: idx === 24 ? 120 : 0,
      chillStacks: idx === 5 ? 2 : 0,
      sparkTicks: idx === 6 ? 180 : 0,
      plagueTicks: idx === 17 ? 240 : 0,
      grappleTargetId: idx === 1 ? 1 : null,
      grappledById: idx === 0 ? 2 : null,
      pushTicks: idx === 9 ? 30 : 0,
      slowTicks: idx === 14 ? 60 : 0,
      surfTicks: idx === 21 ? 45 : 0,
      hasteTicks: idx === 1 ? 60 : 0,
      powerTicks: idx === 1 ? 60 : 0,
      airborneTicks: idx === 12 ? 40 : 0,
    };
    const roleState =
      meta.key === 'wind'
        ? { wake: [{ x: 100, y: 120, age: 0 }, { x: 120, y: 130, age: 10 }, { x: 140, y: 145, age: 20 }] }
        : meta.key === 'tide'
          ? { waves: [{ x: 420, y: 130, dx: 1, dy: 0, width: 210 }], flow: 1 }
          : meta.key === 'plague'
            ? { infectedIds: [1, 2] }
            : {};
    return createBallSnapshot({
      id,
      slotIndex: idx,
      roleKey: meta.key,
      factionId: `f${idx}`,
      alive: true,
      x,
      y,
      vx: 140,
      vy: -90,
      hp: meta.hp - 10,
      maxHp: meta.hp,
      shield: meta.key === 'shield' ? 12 : meta.key === 'dice' ? 15 : 0,
      facingAngle: 0.4,
      status,
      roleState,
      telemetry: telemetryByRole[meta.key],
    });
  });

  const entities = Object.fromEntries(ENTITY_COLLECTIONS.map((k) => [k, []]));
  entities.beams.push(createEntityRecord({ eid: 1, ownerId: 3, ownerSlotIndex: 2, progress: 0.3, x1: 120, y1: 120, x2: 420, y2: 240 }));
  entities.shards.push(
    createEntityRecord({ eid: 2, ownerId: 6, ownerSlotIndex: 5, progress: 0.4, kind: 'frost', x: 250, y: 200, vx: 120, vy: 30, targetId: 1 }),
    createEntityRecord({ eid: 3, ownerId: 16, ownerSlotIndex: 15, progress: 0.5, kind: 'glass', x: 300, y: 220, vx: -90, vy: 80 }),
    createEntityRecord({ eid: 4, ownerId: 21, ownerSlotIndex: 20, progress: 0.5, kind: 'cell', x: 350, y: 220, vx: 60, vy: -40 }),
    createEntityRecord({ eid: 5, ownerId: 25, ownerSlotIndex: 24, progress: 0.5, kind: 'wisp', x: 400, y: 220, vx: 80, vy: 20 }),
  );
  entities.wells.push(createEntityRecord({ eid: 6, ownerId: 9, ownerSlotIndex: 8, progress: 0.5, x: 500, y: 260, radius: 210, mass: 3 }));
  entities.gusts.push(
    createEntityRecord({ eid: 7, ownerId: 10, ownerSlotIndex: 9, progress: 0.4, kind: 'wind', x: 440, y: 260, radius: 95 }),
    createEntityRecord({ eid: 8, ownerId: 19, ownerSlotIndex: 18, progress: 0.4, kind: 'tide', x: 480, y: 0, direction: 1 }),
  );
  entities.boulders.push(
    createEntityRecord({ eid: 9, ownerId: 11, ownerSlotIndex: 10, progress: 0.6, kind: 'rock', x: 300, y: 150, targetX: 400, targetY: 280 }),
    createEntityRecord({ eid: 10, ownerId: 17, ownerSlotIndex: 16, progress: 0.5, kind: 'dice', x: 520, y: 200, radius: 95, face: 6 }),
  );
  entities.links.push(
    createLinkRecord({ eid: 11, ownerId: 20, ownerSlotIndex: 19, progress: 0.5, aId: 1, bId: 2, limit: 400, dist: 320, tensionRatio: 0.8 }),
  );
  entities.missiles.push(
    createEntityRecord({ eid: 12, ownerId: 12, ownerSlotIndex: 11, progress: 0.6, kind: 'disc', x: 560, y: 260, returning: true }),
    createEntityRecord({ eid: 13, ownerId: 15, ownerSlotIndex: 14, progress: 0.3, kind: 'bee', x: 600, y: 200, vx: 80, vy: -40 }),
    createEntityRecord({ eid: 14, ownerId: 23, ownerSlotIndex: 22, progress: 0.5, kind: 'bottle', x: 620, y: 240, reagentIndex: 1, side: -1 }),
    createEntityRecord({ eid: 15, ownerId: 17, ownerSlotIndex: 16, progress: 0.4, kind: 'crown', x: 640, y: 260, vx: 90, vy: 20 }),
    createEntityRecord({ eid: 16, ownerId: 17, ownerSlotIndex: 16, progress: 0.4, kind: 'coin', x: 660, y: 260, vx: -60, vy: 50 }),
    createEntityRecord({ eid: 17, ownerId: 17, ownerSlotIndex: 16, progress: 0.4, kind: 'die', x: 680, y: 260, vx: 50, vy: 50, face: 4 }),
  );
  entities.portals.push(createEntityRecord({ eid: 18, ownerId: 3, ownerSlotIndex: 2, progress: 0.5, x: 180, y: 300, charged: true }));
  entities.thorns.push(createEntityRecord({ eid: 19, ownerId: 5, ownerSlotIndex: 4, progress: 1, x: 240, y: 340, bloomed: true }));
  entities.walls.push(createEntityRecord({ eid: 20, ownerId: 24, ownerSlotIndex: 23, progress: 0.5, x: 740, y: 280, axis: 'x', hp: 2 }));
  entities.flames.push(
    createEntityRecord({ eid: 21, ownerId: 14, ownerSlotIndex: 13, progress: 0.3, x: 180, y: 400 }),
    createEntityRecord({ eid: 22, ownerId: 14, ownerSlotIndex: 13, progress: 0.3, x: 210, y: 405 }),
  );
  entities.honey.push(createEntityRecord({ eid: 23, ownerId: 15, ownerSlotIndex: 14, progress: 0.4, x: 320, y: 410 }));
  entities.potions.push(createEntityRecord({ eid: 24, ownerId: 23, ownerSlotIndex: 22, progress: 0.4, x: 420, y: 410, reagentIndex: 0 }));
  entities.mirrors.push(createEntityRecord({ eid: 25, ownerId: 16, ownerSlotIndex: 15, progress: 0.5, x: 520, y: 410, radius: 28 }));
  entities.subOrbs.push(createEntityRecord({ eid: 26, ownerId: 21, ownerSlotIndex: 20, progress: 0.5, x: 620, y: 410, radius: 15, hp: 18 }));
  entities.faults.push(createEntityRecord({ eid: 27, ownerId: 11, ownerSlotIndex: 10, progress: 0.4, x: 720, y: 410 }));
  entities.heartTraps.push(createEntityRecord({ eid: 28, ownerId: 8, ownerSlotIndex: 7, progress: 0.5, x: 820, y: 410 }));
  entities.timeMarks.push(createEntityRecord({ eid: 29, ownerId: 13, ownerSlotIndex: 12, progress: 0.5, x: 880, y: 350, targetId: 1 }));

  ITEM_CATALOG.forEach((item, i) => entities.pickups.push(createEntityRecord({
    eid: 30 + i, ownerId: null, ownerSlotIndex: 0, progress: 0.2, kind: item.key, x: 100 + i * 60, y: 460, born: 100, life: 1200,
  })));

  const lava = { ownerId: 1, ownerSlotIndex: 0, progress: 0.5, scale: 1, born: 300, life: 480 };
  entities.lava.push(
    createEntityRecord({ ...lava, eid: 60, kind: 'bomb', fromX: 500, fromY: 260, x: 620, y: 300, r: 46 }),
    createEntityRecord({ ...lava, eid: 61, kind: 'pool', x: 300, y: 300, r: 46 }),
    createEntityRecord({ ...lava, eid: 62, kind: 'stream', x: 400, y: 200, angle: 0.4, halfX: 90, halfY: 30, flowing: true }),
    createEntityRecord({ ...lava, eid: 63, kind: 'crust', x: 700, y: 200, r: 33, hits: 2 }),
  );

  return createSnapshot({
    tick: 360,
    elapsed: 3,
    width: 1000,
    height: 520,
    mapKey: 'chaos',
    mode,
    balls,
    entities,
  });
}

function buildAll80ProtocolEvents() {
  const tick = 360;
  const payloads = {
    round_start: { tick, ballCount: 27 },
    wall_bounce: { tick, ballId: 1, roleKey: 'sword', stacks: 3, hitBarrier: false, x: 30, y: 120, normalX: 1, normalY: 0 },
    collision_chip: { tick, aId: 1, bId: 2, x: 140, y: 120, damage: 1 },
    damage: { tick, sourceId: 1, targetId: 2, amount: 12, rawAmount: 12, kind: 'sword_slash', x: 200, y: 120, sourceRoleKey: 'sword' },
    heal: { tick, ballId: 2, amount: 5, x: 200, y: 120, sourceKind: 'vampire_drain' },
    shield_block: { tick, targetId: 4, sourceId: 1, absorbed: 4, parried: 2, remaining: 8, x: 300, y: 120 },
    shield_break: { tick, targetId: 4, sourceId: 1, targetX: 100, targetY: 120, counterDamage: 8, x: 300, y: 120 },
    trail_reset: { tick, ballId: 3, reason: 'portal_warp' },
    ball_eliminated: { tick, ballId: 2, killerId: 1, factionId: 'f1', x: 200, y: 120 },
    ball_entered: { tick, ballId: 2, factionId: 'red', x: 400, y: 200 },
    match_ended: { tick, winnerFactionId: 'f0', winnerBallId: 1, isDraw: false },
    invulnerable_deflect: { tick, targetId: 22, sourceId: 1, x: 500, y: 300 },
    deployable_destroyed: { tick, eid: 20, entityKind: 'wall', ownerId: 24, destroyerId: 1, x: 740, y: 280 },
    sword_slash: { tick, ballId: 1, targetId: 2, angle: 0.3, stacks: 10, armorBreak: true, damage: 43, tier: 2, x: 120, y: 120 },
    sword_tier_up: { tick, ballId: 1, tier: 2, stacks: 10 },
    vampire_bite: { tick, ballId: 2, targetId: 1, durationTicks: 360 },
    vampire_drain: { tick, sourceId: 2, targetId: 1, amount: 2, reserveBalance: 3, isInitial: true, x: 180, y: 120 },
    portal_open: { tick, ballId: 3, eid: 18, x: 180, y: 300 },
    portal_warp: { tick, ballId: 3, fromEid: 18, toEid: 19, fromX: 180, fromY: 300, toX: 480, toY: 300 },
    portal_resonate: { tick, ballId: 3, eid: 18, bonusDamage: 3 },
    shield_bash: { tick, ballId: 4, targetId: 1, angle: 0.4, cost: 6, damage: 17, x: 300, y: 120 },
    garden_seed: { tick, ballId: 5, eid: 19, x: 240, y: 340 },
    garden_bloom: { tick, x: 240, y: 340, ballId: 5, eid: 19, radius: 77, damage: 12, heal: 3 },
    garden_thorn_hit: { tick, ballId: 5, targetId: 1, eid: 19, bloomed: true, damage: 12, heal: 3, x: 240, y: 340 },
    frost_lance: { tick, ballId: 6, eid: 2, x: 250, y: 200 },
    frost_chill: { tick, ballId: 6, targetId: 1, stacks: 2, x: 120, y: 120 },
    frost_freeze: { tick, ballId: 6, targetId: 1, durationTicks: 180, chillStacksCleared: 3 },
    frost_shatter: { tick, ballId: 6, targetId: 1, damage: 38, fracturedBonus: true, lowHpBonus: 1 },
    lightning_strike: { tick, ballId: 7, targetId: 1, damage: 14, shieldRatioDamage: 3, hops: [1, 2], seed: 42 },
    lightning_spark_transfer: { tick, fromBallId: 1, toBallId: 2, detonateAtTick: 600 },
    lightning_spark_detonate: { tick, ownerId: 7, ballId: 2, damage: 8, wallTriggered: true, x: 200, y: 120 },
    charm_cast: { tick, ballId: 8, targetId: 1, durationTicks: 300, speedMultiplier: 1.35 },
    charm_heartbreak: { tick, sourceId: 8, targetId: 1, damage: 22, shieldRatioDamage: 4 },
    charm_trap_trigger: { tick, targetId: 1, eid: 28, durationTicks: 144 },
    gravity_well_spawn: { tick, ballId: 9, eid: 6, x: 500, y: 260, pullRadius: 210 },
    gravity_well_collapse: { tick, ballId: 9, eid: 6, x: 500, y: 260, damage: 24, coreBonus: 4 },
    wind_gust_burst: { tick, ballId: 10, eid: 7, fromWake: true, x: 440, y: 260, speedMultiplier: 2.5, primaryDamage: 9 },
    rock_drop: { tick, ballId: 11, eid: 9, x: 400, y: 280, impactDelayTicks: 66 },
    rock_impact: { tick, ballId: 11, eid: 9, x: 400, y: 280, innerDamage: 18, outerDamage: 12 },
    rock_aftershock: { tick, ballId: 11, targetId: 1, damage: 7 },
    magnet_launch: { tick, ballId: 12, eid: 12, targetId: 1, outboundDamage: 12, returnDamage: 5 },
    magnet_lock: { tick, ballId: 12, targetId: 1, cooldownReductionTicks: 120 },
    time_mark: { tick, ballId: 13, targetId: 1, delayTicks: 240 },
    time_rewind: { tick, ballId: 13, targetId: 1, fromX: 300, fromY: 200, toX: 120, toY: 120, damage: 15, selfHeal: 8, extraDamage: 5 },
    ember_loop_detonate: { tick, ballId: 14, damage: 15, affectedIds: [1], polygon: [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 150, y: 200 }], x: 150, y: 133 },
    hive_spawn: { tick, ballId: 15, beeEids: [13, 14, 15] },
    hive_sting: { tick, beeEid: 13, targetId: 1, damage: 4 },
    mirror_summon: { tick, ballId: 16, eid: 25, durationTicks: 480, mimicRoleKey: 'frost', targetId: 1 },
    mirror_swap: { tick, ballId: 16, fromX: 300, fromY: 200, toX: 700, toY: 320, damageReductionRatio: 0.5 },
    mirror_shatter: { tick, ballId: 16, eid: 25, shardCount: 8, x: 520, y: 410 },
    dice_roll: { tick, ballId: 17, face: 6, streak: 3 },
    dice_jackpot: { tick, ballId: 17, bonusShield: 15, coinCount: 28, damagePerCoin: 4 },
    plague_infect: { tick, sourceId: 18, targetId: 1, durationTicks: 600, damagePerSecond: 3 },
    plague_mutate: { tick, targetId: 2, sourceId: 18, infectedCount: 2, damagePerSecond: 4 },
    tide_wave: { tick, ballId: 19, direction: 1, damage: 9 },
    puppet_link: { tick, ballId: 20, aId: 1, bId: 2, eid: 11, durationTicks: 480, transferRatio: 0.4 },
    puppet_transfer: { tick, sourceId: 20, relayId: 1, targetId: 2, transferredDamage: 6 },
    puppet_snap: { tick, ballId: 20, aId: 1, bId: 2, overstretched: true, snapDamage: 14 },
    split_divide: { tick, ballId: 21, thresholdRatio: 0.75, childIds: [26, 27] },
    split_shoot: { tick, ballId: 21, x: 400, y: 300, missileCount: 3 },
    split_merge: { tick, ballId: 21, healedAmount: 12 },
    split_succeed: { tick, predecessorId: 21, successorId: 26 },
    rage_charge: { tick, ballId: 22, targetId: 1, bonusDamage: 10 },
    rage_slash: { tick, ballId: 22, targetId: 1, x: 200, y: 200, angle: 0.5, damage: 12, heal: 3 },
    rage_undying: { tick, ballId: 22, hpLeft: 1, invulnerableTicks: 360 },
    brew_throw: { tick, mixed: false, ballId: 23, eid: 14, reagentIndex: 0, x: 420, y: 410 },
    brew_mix: { tick, ballId: 23, aEid: 24, bEid: 14, mixKind: 'red_blue', x: 420, y: 410 },
    builder_wall_place: { tick, ballId: 24, eid: 20, wallCount: 3 },
    builder_wall_shatter: { tick, ballId: 24, eid: 20, splashDamage: 10, x: 740, y: 280 },
    builder_siege_detonate: { tick, ballId: 24, damage: 14 },
    hunter_hunt: { tick, ballId: 26, action: 'bite', x: 220, y: 150 },
    amber_crystal: { tick, ballId: 27, action: 'break', x: 240, y: 200 },
    stitch_needle: { tick, ballId: 28, action: 'cut', x: 260, y: 210 },
    gladiator_throw: { tick, ballId: 29, action: 'throw', x: 280, y: 220 },
    parasite_infest: { tick, ballId: 30, action: 'burst', x: 300, y: 230 },
    origami_fold: { tick, ballId: 31, action: 'tear', x: 320, y: 240 },
    bomber_bomb: { tick, ballId: 32, action: 'detonate', x: 340, y: 250 },
    chest_trigger: { tick, ballId: 33, action: 'bite', x: 360, y: 260 },
    bubble_pop: { tick, ballId: 34, action: 'giant_pop', x: 380, y: 270 },
    mimic_copy: { tick, ballId: 35, action: 'copy', roleKey: 'sword', x: 400, y: 280 },
    referee_whistle: { tick, ballId: 36, action: 'decree', rule: 'no_wall', x: 420, y: 260 },
    angler_hook: { tick, ballId: 37, action: 'cast', x: 440, y: 240 },
    shade_shadow: { tick, ballId: 38, action: 'backstab', x: 460, y: 220 },
    lux_laser: { tick, ballId: 39, action: 'fire', x: 480, y: 200 },
    tetro_drop: { tick, ballId: 40, action: 'land', x: 500, y: 180 },
    sweeper_mine: { tick, ballId: 41, action: 'mine', x: 520, y: 160 },
    firework_burst: { tick, ballId: 42, action: 'ring', x: 540, y: 140 },
    snake_body: { tick, ballId: 43, action: 'cut', x: 400, y: 200 },
    cue_shot: { tick, ballId: 44, action: 'black', x: 400, y: 200 },
    paint_splat: { tick, ballId: 45, action: 'dry', x: 400, y: 200 },
    chef_cook: { tick, ballId: 46, action: 'feast', x: 400, y: 200 },
    drum_beat: { tick, ballId: 47, action: 'beat', x: 400, y: 200 },
    snow_roll: { tick, ballId: 48, action: 'smash', x: 400, y: 200 },
    weather_shift: { tick, ballId: 49, action: 'storm', x: 400, y: 200 },
    train_run: { tick, ballId: 50, action: 'crash', x: 400, y: 200 },
    cat_mood: { tick, ballId: 51, action: 'frenzy', x: 400, y: 200 },
    doll_split: { tick, ballId: 52, action: 'shed_shell', x: 400, y: 200 },
    frog_leap: { tick, ballId: 53, action: 'splash', x: 400, y: 200 },
    spider_web: { tick, ballId: 54, action: 'snap', x: 400, y: 200 },
    volcano_erupt: { tick, ballId: 1, action: 'quake', x: 400, y: 200 },
    ghost_phase: { tick, ballId: 25, durationTicks: 300 },
    ghost_wisp: { tick, ballId: 25, targetId: 1, damage: 13 },
    wind_wall_slam: { tick, ballId: 1, ownerId: 10, x: 28, y: 200, normalX: 1, normalY: 0, damage: 9, isPrimary: true },
    magnet_turnaround: { tick, ballId: 12, eid: 20 },
    magnet_catch: { tick, ballId: 12, eid: 20 },
    time_tick: { tick, ballId: 13, remainingTicks: 60 },
    dice_volley: { tick, ballId: 17, round: 1 },
    skill_hit: { tick, sourceId: 1, targetId: 2, kind: 'portal_beam', x: 200, y: 120 },
    item_pickup: { tick, ballId: 1, item: 'heal', x: 300, y: 300 },
    terrain_warp: { tick, ballId: 1, fromX: 300, fromY: 300, toX: 600, toY: 200 },
    area_blast: { tick, ownerId: 23, roleKey: 'brew', x: 420, y: 410, radius: 145, variant: 'red_blue', durationTicks: 48, impactPower: 4 },
  };

  const eventTypes = Object.values(EVENT_TYPES);
  assert.equal(Object.keys(payloads).length, eventTypes.length);
  return eventTypes.map((type) => {
    const ev = createEvent(type, payloads[type]);
    assert.deepEqual(validateEvent(ev), [], `invalid test event ${type}`);
    return ev;
  });
}

test('ClientVfxStore / AudioConsumer / FeedbackConsumer 消费全部协议事件且不修改输入', () => {
  const snapshot = deepFreeze(buildAll27BallsSnapshot('running'));
  const events = Object.freeze(buildAll80ProtocolEvents());

  const { MockAudioContext, started } = createMockAudioContext();
  const prevAudio = globalThis.AudioContext;
  globalThis.AudioContext = MockAudioContext;

  try {
    const vfx = new ClientVfxStore({ seed: 12345, visualFlags: DEFAULT_VISUAL_FLAGS });
    const audio = new AudioConsumer({ registry: RoleVisualRegistry, maxPolyphony: 24, throttleMs: 40 });
    const vibrated = [];
    const feedback = new FeedbackConsumer({
      vfxStore: vfx,
      motionEnabled: true,
      vibrate: (ms) => vibrated.push(ms),
    });

    assert.equal(audio.unlock(), true);

    // 音频消费绝不反向调用 feedback / shake / vibrate
    const shakeBefore = vfx.shake;
    audio.consume(events, snapshot);
    assert.equal(vfx.shake, shakeBefore, 'AudioConsumer must NOT mutate VFX shake');
    assert.equal(vibrated.length, 0, 'AudioConsumer must NOT trigger vibration');
    assert.ok(started.length > 0 && started.length <= 24, `polyphony cap enforced (got ${started.length})`);

    // 40ms 节流验证：同一角色连续 wall_bounce 不重复发声
    const voicesBefore = started.length;
    const bounceEv = createEvent(EVENT_TYPES.WALL_BOUNCE, {
      tick: 361,
      ballId: 1,
      roleKey: 'sword',
      stacks: 4,
      hitBarrier: false,
      x: 30,
      y: 120,
      normalX: 1,
      normalY: 0,
    });
    audio.consume([bounceEv, bounceEv, bounceEv], snapshot);
    assert.equal(started.length, voicesBefore, 'duplicate bounce within 40ms should be throttled');

    // VFX 与 Feedback 消费全部 80 事件
    vfx.recordSnapshot(snapshot);
    vfx.consume(events, snapshot);
    feedback.consume(events, snapshot);

    assert.ok(vfx.particles.length <= MAX_PARTICLES, `particles capped <= ${MAX_PARTICLES}`);
    assert.ok(vfx.texts.length > 0, 'floating combat texts generated');
    assert.ok(vfx.shake > 0, 'feedback consumer drove screen shake');
    assert.ok(vibrated.length > 0, 'feedback consumer triggered haptics');
    assert.ok(vfx.swings.length > 0 && vfx.arcs.length > 0 && vfx.jackpots.length > 0);
    // 默认关闭的实验钩子不产生特效
    assert.equal(vfx.shieldBreakBeams.length, 0);
    assert.equal(vfx.mirrorAfterimages.length, 0);
    assert.equal(vfx.deflectSparks.length, 0);

    // 粒子软上限压力测试（高优先级覆盖低优先级，绝不超 240）
    for (let i = 0; i < 80; i++) {
      vfx.emitParticles(100, 100, '#ffffff', 6, 0);
    }
    assert.equal(vfx.particles.length, MAX_PARTICLES);
    vfx.emitParticles(200, 200, '#ff3449', 10, 2);
    assert.equal(vfx.particles.length, MAX_PARTICLES);

    // tick 推进与清理
    for (let i = 0; i < 60; i++) vfx.tick(0.05);
    assert.equal(vfx.particles.length, 0);
    assert.equal(vfx.texts.length, 0);
    assert.equal(vfx.shake, 0);
  } finally {
    globalThis.AudioContext = prevAudio;
  }
});

test('ArenaRenderer 8 层渲染覆盖 27 角色与全部实体，零 DOM 访问与零 canvas.style 写入', () => {
  const prevDoc = globalThis.document;
  // 故意移除 document 验证 ArenaRenderer.draw() 零 DOM 依赖
  globalThis.document = undefined;

  try {
    const ctx = createMockCanvasContext();
    const styleWrites = [];
    const canvas = {
      width: 1000,
      height: 520,
      style: new Proxy({}, {
        set(target, prop, value) {
          styleWrites.push(prop);
          target[prop] = value;
          return true;
        },
      }),
      getContext: () => ctx,
    };

    const flags = createVisualFlags({
      hitFlash: true,
      shieldBreakBeam: true,
      mirrorAfterimage: true,
      invulnerableSparks: true,
      puppetTensionShake: true,
      duplicateSeatBadge: true,
    });

    const vfx = new ClientVfxStore({ seed: 99, visualFlags: flags });
    const snapshot = deepFreeze(buildAll27BallsSnapshot('running'));
    const events = buildAll80ProtocolEvents();
    vfx.recordSnapshot(snapshot);
    vfx.consume(events, snapshot);
    vfx.addShake(5);

    const renderer = new ArenaRenderer({
      canvas,
      ctx,
      registry: RoleVisualRegistry,
      palette: ROLE_PALETTE,
      visualFlags: flags,
      sprites: new SpriteCache(),
    });

    for (const mode of ['ready', 'running', 'paused', 'ended']) {
      const snap = deepFreeze(buildAll27BallsSnapshot(mode));
      if (mode === 'ended') vfx.finishTimer = 0;
      renderer.draw(snap, vfx, { motionEnabled: true });
    }

    assert.equal(styleWrites.length, 0, 'ArenaRenderer.draw must never touch canvas.style');
    const clearCount = ctx._calls.filter((c) => Array.isArray(c) && c[0] === 'clearRect').length;
    assert.equal(clearCount, 4);
    const hasShakeTranslate = ctx._calls.some(
      (c) => Array.isArray(c) && c[0] === 'translate' && (c[1] !== 0 || c[2] !== 0),
    );
    assert.ok(hasShakeTranslate, 'in-canvas L0 shake translate should run');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('ArenaViewport 限制 DPR <= 2 且防护零/负舞台尺寸（z >= 0.1）', () => {
  const prevDpr = globalThis.devicePixelRatio;
  globalThis.devicePixelRatio = 3;
  try {
    const ctx = createMockCanvasContext();
    const canvas = { width: 0, height: 0, style: {}, getContext: () => ctx };
    const stage = { clientWidth: 0, clientHeight: -50 };
    const viewport = new ArenaViewport({ canvas, ctx, stage, maxDpr: 2 });

    const tiny = viewport.fit(1000, 520);
    assert.ok(tiny.z >= 0.1, `z must have floor 0.1, got ${tiny.z}`);
    assert.ok(tiny.dpr <= 2, `dpr must be capped <= 2, got ${tiny.dpr}`);
    assert.ok(tiny.scale <= 2, `backing scale must be capped <= 2, got ${tiny.scale}`);
    assert.ok(canvas.width > 0 && canvas.height > 0);

    stage.clientWidth = 1440;
    stage.clientHeight = 900;
    const wide = viewport.fit(1000, 520);
    assert.equal(wide.dpr, 2);
    assert.equal(wide.scale, 2);
    assert.equal(canvas.width, 2000);
    assert.equal(canvas.height, 1040);
  } finally {
    globalThis.devicePixelRatio = prevDpr;
  }
});

test('PortraitCache 按需惰性渲染全部 27 角色肖像并使用 plugin.portrait 变换', () => {
  const transforms = [];
  let createdCanvases = 0;
  const cache = new PortraitCache({
    registry: RoleVisualRegistry,
    palette: ROLE_PALETTE,
    createCanvas: (w, h) => {
      createdCanvases += 1;
      const ctx = createMockCanvasContext();
      for (const name of ['translate', 'scale']) {
        const original = ctx[name];
        ctx[name] = (...args) => {
          transforms.push([name, ...args]);
          original(...args);
        };
      }
      return {
        width: w,
        height: h,
        getContext: () => ctx,
        toDataURL: () => `data:image/png;base64,portrait_${createdCanvases}`,
      };
    },
  });

  // 构造时零预渲染
  assert.equal(createdCanvases, 0);
  assert.equal(cache.has('sword'), false);

  // 剑客使用专属 portrait 偏移，无 id === 0 硬编码
  const swordUrl = cache.getDataUrl('sword');
  assert.match(swordUrl, /^data:image\/png;base64,/);
  assert.equal(createdCanvases, 1);
  assert.deepEqual(transforms.slice(0, 2), [
    ['translate', 110, 186],
    ['scale', 2.48, 2.48],
  ]);

  // 重复读取命中缓存
  assert.equal(cache.getDataUrl('sword'), swordUrl);
  assert.equal(createdCanvases, 1);

  // 其余 24 角色按需生成
  for (const meta of ROLE_CATALOG) {
    const html = cache.getImgHtml(meta.key);
    assert.match(html, /<img class="art" alt="" src="data:image\/png;base64,/);
    assert.equal(cache.has(meta.key), true);
  }
  assert.equal(createdCanvases, 54);
});

test('label 在 save/restore 回滚 ctx.font 后仍无条件重设字体（防 HP 数字缩成 10px 回归）', () => {
  // 带真实 save()/restore() 状态栈语义的轻量 mock：restore 还原包括 font 在内的全部属性
  const stateStack = [];
  const state = { font: '10px sans-serif' };
  const ctx = {
    get font() {
      return state.font;
    },
    set font(value) {
      state.font = String(value);
    },
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillStyle: '',
    strokeStyle: '',
    lineJoin: 'miter',
    lineWidth: 1,
    save() {
      stateStack.push({ ...state });
    },
    restore() {
      Object.assign(state, stateStack.pop());
    },
    fillText: () => {},
    strokeText: () => {},
  };

  // 第一球：restore 会把真实 ctx.font 回滚回默认 '10px sans-serif'
  ctx.save();
  label(ctx, '86', 0, 0, '#ffffff', 21);
  assert.equal(ctx.font, '900 21px system-ui');
  ctx.restore();
  assert.equal(ctx.font, '10px sans-serif', '前置条件：restore 必须真实回滚 font');

  // 第二球：label 必须再次设置 font——任何 JS 侧 font 缓存都会让这里退化成 10px
  ctx.save();
  label(ctx, '86', 0, 0, '#ffffff', 21);
  assert.equal(ctx.font, '900 21px system-ui', 'restore 后第二次 label 必须重设字体，绝不退化为 10px sans-serif');
  ctx.restore();
});
