import test from 'node:test';
import assert from 'node:assert/strict';
import { boot } from '../../src/main.js';
import { MatchEngine } from '../../src/engine/MatchEngine.js';
import { getScenario, listScenarios } from '../../src/engine/scenarios/index.js';
import { ROLE_CATALOG } from '../../src/config/catalog.js';
import { DT } from '../../src/config/constants.js';
import { AudioConsumer } from '../../src/client/audio/consumer.js';
import { FeedbackConsumer } from '../../src/client/feedback/consumer.js';
import { ClientVfxStore } from '../../src/client/vfx/store.js';
import { ArenaRenderer } from '../../src/client/render/scene.js';
import { RoleVisualRegistry } from '../../src/client/roles/index.js';

// Record paths at paint time. An arc that is constructed but never stroked is invisible.
function canvasSpy() {
  const calls = [];
  const stack = [];
  let path = [];
  const ctx = { globalAlpha: 1, lineWidth: 1, fillStyle: '', strokeStyle: '', rotation: 0 };
  const record = (op, args) => {
    const color = op.startsWith('stroke') ? ctx.strokeStyle : ctx.fillStyle;
    calls.push({ op, args, color, width: ctx.lineWidth, alpha: ctx.globalAlpha, rotation: ctx.rotation, path });
  };
  ctx.save = () => stack.push({
    fillStyle: ctx.fillStyle, strokeStyle: ctx.strokeStyle,
    globalAlpha: ctx.globalAlpha, lineWidth: ctx.lineWidth, rotation: ctx.rotation,
  });
  ctx.restore = () => Object.assign(ctx, stack.pop());
  ctx.beginPath = () => { path = []; };
  ctx.createRadialGradient = () => ({ addColorStop() {} });
  for (const name of ['moveTo', 'lineTo', 'arc', 'ellipse', 'quadraticCurveTo', 'bezierCurveTo']) {
    ctx[name] = (...args) => path.push([name, ...args]);
  }
  ctx.rotate = (angle) => {
    ctx.rotation += angle;
    record('rotate', [angle]);
  };
  for (const name of ['fill', 'stroke', 'fillText', 'strokeText', 'fillRect', 'translate', 'scale']) {
    ctx[name] = (...args) => record(name, args);
  }
  for (const name of ['closePath', 'clearRect', 'strokeRect', 'drawImage', 'setLineDash', 'setTransform', 'transform']) {
    ctx[name] = () => {};
  }
  return { ctx, calls };
}

// Only the audio output device is mocked. The consumer schedules actual envelopes.
function captureAudio(notes) {
  const param = () => ({
    setValueAtTime(hz) { this.from = hz; },
    exponentialRampToValueAtTime(hz) { this.to = hz; },
    linearRampToValueAtTime() {},
  });
  const source = () => ({
    frequency: param(), connect() {},
    start() { notes.push([this.frequency.from, this.frequency.to, this.type]); },
    stop() { this.onended?.(); },
  });
  const previous = globalThis.AudioContext;
  globalThis.AudioContext = class {
    currentTime = 0;
    sampleRate = 44100;
    createBuffer() { return { getChannelData: () => new Float32Array(32) }; }
    createGain() { return { gain: param(), connect() {} }; }
    createOscillator() { return source(); }
    createBufferSource() { return { ...source(), type: 'noise', connect(filter) { this.frequency = filter.frequency; } }; }
    createBiquadFilter() { return { Q: {}, frequency: param(), connect() {} }; }
  };
  try {
    const audio = new AudioConsumer({ registry: RoleVisualRegistry, throttleMs: 0 });
    assert.ok(audio.unlock());
    return audio;
  } finally {
    if (previous === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = previous;
  }
}

const close = (a, b) => Math.abs(a - b) < 1e-7;
const isArc = (call, radius) => call.path.some(([op, , , r]) => op === 'arc' && close(r, radius));
const paint = (calls, op, color) => calls.filter((d) => d.op === op && d.color === color && d.alpha > 0);
const transformed = (calls, op, ...args) =>
  calls.some((d) => d.op === op && args.every((n, i) => close(n, d.args[i])));
const texts = (calls) => calls.filter((d) => d.op === 'fillText' && d.alpha > 0).map((d) => d.args[0]);
const tone = (notes, from, to) => notes.filter(([a, b]) => close(a, from) && close(b, to));

function match(...roles) {
  const engine = new MatchEngine({ seed: 1, seats: roles.map((roleKey) => ({ roleKey })) });
  engine.dispatch({ type: 'start' });
  return engine;
}

function arrange(engine, setup) {
  const saved = engine.exportState();
  setup(saved.balls, saved.entities, saved.tick);
  engine.importState(saved);
  return engine;
}

function play(input) {
  const scenario = typeof input === 'string';
  const engine = scenario ? MatchEngine.createScenarioEngine(input) : input;
  const limit = scenario ? Math.ceil(getScenario(input).durationSec / DT) : 3000;
  const vfx = new ClientVfxStore();
  const { ctx, calls } = canvasSpy();
  const renderer = new ArenaRenderer({ ctx });
  const notes = [];
  const shakes = [];
  const audio = captureAudio(notes);
  const feedback = new FeedbackConsumer({ vfxStore: vfx, vibrate() {} });
  const shake = vfx.addShake.bind(vfx);
  vfx.addShake = (power) => { shakes.push(power); shake(power); };
  const events = [];
  let snapshot = engine.snapshot();
  function consume(batch) {
    events.push(...batch);
    vfx.consume(batch, snapshot);
    audio.consume(batch, snapshot);
    feedback.consume(batch, snapshot);
    vfx.recordSnapshot(snapshot);
  }
  consume(engine.drainEvents());
  function step(ticks = 1) {
    for (let i = 0; i < ticks; i++) {
      const next = engine.step();
      snapshot = next.snapshot;
      vfx.tick(DT);
      consume(next.events);
    }
    return snapshot;
  }
  function until(type, accept = () => true) {
    const find = () => events.find((e) => e.type === type && accept(e));
    for (let i = 0; i < limit && snapshot.mode === 'running' && !find(); i++) step();
    assert.ok(find(), `${input}: missing ${type}`);
    return find();
  }
  function draw() {
    calls.length = 0;
    renderer.draw(snapshot, vfx, { motionEnabled: false });
    return calls.slice();
  }
  return { step, until, draw, engine, vfx, events, notes, shakes, get snap() { return snapshot; } };
}

test('猎手潜水只露背鳍，出水绘制上下颚并触发震动', () => {
  const g = play('hunter:2');
  g.until('hunter_hunt', (e) => e.action === 'dive');
  const dive = g.draw();
  assert.ok(paint(dive, 'fill', '#0b386e').length);
  assert.ok(!texts(dive).includes(String(g.snap.balls[0].hp)));
  g.until('hunter_hunt', (e) => e.action === 'bite');
  assert.equal(paint(g.draw(), 'fill', '#ec4660').length, 2);
  assert.ok(g.shakes.includes(5));
});

test('封存演示依次绘制来袭灵火、晶内藏品和破晶碎片', () => {
  const g = play('amber:1');
  const shot = g.step(10).entities.shards[0];
  assert.ok(transformed(g.draw(), 'translate', shot.x, shot.y));
  g.until('amber_crystal', (e) => e.action === 'store');
  assert.ok(paint(g.draw(), 'fill', '#36e4dc').length);
  g.until('amber_crystal', (e) => e.action === 'break');
  assert.ok(paint(g.draw(), 'fill', '#fff4aa').length);
});

test('潮汐师水带起伏，高光和水珠沿弧移动，暂停时保持同一帧', () => {
  const scene = play('tide:0');
  const water = () => scene.draw().filter((d) =>
    ['#32bfff', '#d8fbff', '#b6f4ff'].includes(d.color) && ['fill', 'stroke'].includes(d.op));
  const first = water();
  assert.deepEqual(water(), first);
  scene.step(24);
  const next = water();
  for (const color of ['#32bfff', '#d8fbff', '#b6f4ff']) {
    const paths = (frame) => frame.filter((d) => d.color === color).map((d) => d.path);
    assert.ok(paths(first).length >= 3);
    assert.notDeepEqual(paths(first), paths(next));
  }
});

test('all 54 roles draw upright HP at a nonzero insignia rotation phase', () => {
  assert.equal(ROLE_CATALOG.length, 54);
  for (const { key } of ROLE_CATALOG) {
    const snapshot = MatchEngine.createScenarioEngine(`${key}:0`).snapshot();
    const ball = snapshot.balls[0];
    const { ctx, calls } = canvasSpy();
    RoleVisualRegistry.get(key).drawBody(ctx, { ball, snapshot, time: 1.7, angle: 0.8 });
    const labels = calls.filter((d) => d.op === 'fillText' && d.args[0] === String(Math.round(ball.hp)));
    assert.equal(labels.length, 1, `${key} HP label`);
    assert.ok(Math.abs(labels[0].rotation) < 1e-6, `${key} HP rotated ${labels[0].rotation} radians`);
  }
});

test('real duel and six-ball brawl paint outlined damage, healing and callouts', () => {
  const duel = match('sword', 'vampire');
  // Give the vampire armor for a visible tier-one break on this seed's first contact.
  arrange(duel, (balls) => { balls[1].shield = 8; });
  const brawl = match('sword', 'vampire', 'garden', 'shield', 'plague', 'rage');
  for (const [engine, callout] of [[duel, '破甲'], [brawl, '狂击']]) {
    const g = play(engine);
    const draws = [];
    for (let i = 0; i < 1460; i++) {
      const count = g.events.length;
      g.step();
      if (g.events.length !== count && g.vfx.texts.length) draws.push(...g.draw());
    }
    const labels = texts(draws);
    for (const pattern of [/^−\d+$/, /^\+\d+$/, new RegExp(callout)]) {
      const msg = labels.find((s) => pattern.test(s));
      assert.ok(msg, String(pattern));
      assert.ok(paint(draws, 'strokeText', '#08090d').some((d) => d.width === 2.5 && d.args[0] === msg));
    }
    if (engine === duel) assert.equal(g.events.find((e) => e.type === 'sword_tier_up').stacks, 5);
  }
});

test('four sword tiers preserve the pre-reset blade, crescent, pitch and shake', () => {
  for (let tier = 0; tier <= 3; tier++) {
    const g = play(`sword:${tier}`);
    const ev = g.until('sword_slash');
    assert.equal(ev.stacks, tier * 5);
    assert.equal(ev.tier, tier);
    assert.equal(g.snap.balls[0].roleState.stacks, 0);
    assert.ok(g.shakes.includes(3 + tier * 2));
    assert.equal(tone(g.notes, [940, 420, 1580, 1280][tier], [680, 190, 1300, 115][tier]).length, 1);
    g.step(8);
    const frame = g.draw();
    const color = tier === 3 ? '#51faff' : '#ffdb39';
    assert.ok(paint(frame, 'fill', color).some((d) => d.path.length >= 72));
    assert.ok(transformed(frame, 'scale', 1 + ev.stacks * 0.046, 1 + ev.stacks * 0.028));
    const p = 8 / 30;
    assert.ok(transformed(frame, 'rotate', -1.27 + (tier === 1 ? 2.65 * p / 0.9 : 3.63 * p)));
    if (tier === 1) {
      assert.ok(texts(frame).includes('破甲'));
      assert.ok(texts(frame).includes('挡 10'));
      assert.ok(!g.events.some((e) => e.kind === 'shield_counter'));
    }
  }
});

test('portal opening scales from birth, and warp paints a full length 240-tick beam', () => {
  const gate = play('portal:1');
  gate.until('portal_open');
  gate.step(15);
  assert.ok(transformed(gate.draw(), 'scale', 0.775, 0.775));
  const g = play('portal:0');
  g.until('portal_warp');
  const beam = g.step(10).entities.beams[0];
  assert.equal(beam.life, 240);
  assert.equal(beam.progress, 10 / 240);
  const length = Math.hypot(beam.zx - beam.ax, beam.zy - beam.ay);
  assert.ok(length > 200);
  assert.ok(paint(g.draw(), 'stroke', '#b752ff').some((d) =>
    d.path.some(([op, x, y]) => op === 'lineTo' && x === length && y === 0)));
});

test('frost keeps its launch direction, and freezing clears the trail', () => {
  const g = play('frost:1');
  g.until('frost_lance');
  const initial = g.snap.entities.shards[0].vy;
  const { balls, entities } = g.step(16);
  const lance = entities.shards.find((s) => s.kind === 'lance');
  assert.equal(lance.vy, initial);
  const frame = g.draw();
  assert.ok(transformed(frame, 'rotate', Math.atan2(lance.vy, lance.vx)));
  assert.equal(paint(frame, 'fill', '#4fbeff80').length, 1);
  const freeze = play('frost:0');
  const { targetId } = freeze.until('frost_freeze');
  assert.ok(freeze.events.some((e) => e.type === 'trail_reset' && e.reason === 'freeze' && e.ballId === targetId));
  assert.ok(!freeze.vfx.trails.has(targetId));
});

test('six-pip dice fall above six telegraphs and explode into 48-tick rings', () => {
  const g = play('dice:5');
  g.until('dice_roll');
  const frame = g.draw();
  assert.equal(paint(frame, 'stroke', '#ff7adb77').filter((d) => isArc(d, 95)).length, 6);
  assert.ok(paint(frame, 'fill', '#301b5f').length >= 36);
  const bomb = g.snap.entities.boulders[0];
  assert.ok(transformed(frame, 'translate', bomb.x, bomb.y - 90));
  const hit = g.until('area_blast');
  assert.deepEqual([hit.radius, hit.variant, hit.impactPower, hit.durationTicks], [95, 'dice_bomb', 4, 48]);
  g.step(12);
  assert.ok(g.draw().some((d) => d.op === 'stroke' && d.width === 9 && isArc(d, 95 * (1 - 0.75 * 0.85))));
  assert.ok(g.shakes.includes(4));
});

test('rage claws animate with five blood orbs and expire at 0.65 seconds', () => {
  const g = play('rage:2');
  g.until('rage_slash', (e) => e.heal > 0);
  g.step(19);
  const frame = g.draw();
  assert.equal(paint(frame, 'stroke', '#ff004c').filter((d) => d.path.some(([op]) => op === 'quadraticCurveTo')).length, 3);
  assert.equal(paint(frame, 'fill', '#ff174e').filter((d) => isArc(d, 6)).length, 5);
  g.step(60);
  assert.equal(g.vfx.slashes.length, 0);
});

test('rock predicts its landing, draws the flight and shockwave, then counts down the fault', () => {
  const g = play('rock:0');
  g.until('rock_drop');
  const rock = g.step(32).entities.boulders[0];
  assert.equal(rock.flightProgress, 0.5);
  assert.equal(rock.targetX, rock.impactX);
  assert.notEqual(rock.x, rock.targetX);
  const frame = g.draw();
  assert.ok(transformed(frame, 'translate', rock.impactX, rock.impactY));
  const y = (rock.y + rock.impactY) / 2;
  assert.ok(transformed(frame, 'translate', (rock.x + rock.impactX) / 2, y - Math.min(145, y - 40)));
  const impact = g.until('rock_impact');
  assert.equal(impact.x, rock.impactX);
  const { boulders, faults } = g.step(15).entities;
  assert.equal(boulders[0].impacted, true);
  assert.equal(boulders[0].impactProgress, 0.25);
  assert.equal(faults[0].progress, 15 / 720);
  assert.ok(paint(g.draw(), 'stroke', '#ffcd86').some((d) => isArc(d, 90)));
  assert.equal(g.step(45).entities.boulders.length, 0);
});

test('an airborne rock lands exactly once after the last rock caster dies', () => {
  const g = play('rock:0');
  g.until('rock_drop');
  arrange(g.engine, ([owner]) => { owner.alive = false; owner.hp = 0; });
  const rock = g.step().entities.boulders[0];
  assert.ok(transformed(g.draw(), 'translate', rock.impactX, rock.impactY));
  g.until('rock_impact');
  assert.ok(paint(g.draw(), 'stroke', '#ffcd86').length);
  assert.equal(g.step(60).entities.boulders.length, 0);
  assert.equal(g.events.filter((e) => e.type === 'rock_impact').length, 1);
});

test('gravity uses 180 active ticks and a distinct 54-tick collapse shockwave', () => {
  const g = play('gravity:0');
  g.until('gravity_well_spawn');
  const well = g.step(89).entities.wells[0];
  assert.equal(well.activeProgress, 0.5);
  assert.equal(well.collapsed, false);
  assert.ok(paint(g.draw(), 'stroke', 'white').some((d) =>
    isArc(d, 43) && close(d.path[0][5], Math.PI / 2)));
  g.until('gravity_well_collapse');
  assert.equal(g.step(27).entities.wells[0].collapseProgress, 0.5);
  assert.ok(paint(g.draw(), 'stroke', '#eefaff').some((d) => isArc(d, 8 + 210 * Math.sqrt(0.5))));
  assert.equal(g.step(27).entities.wells.length, 0);
});

test('garden seedlings mature at 90 ticks and bloom at 720 before the target triggers them', () => {
  const seed = play('garden:1');
  seed.until('garden_seed');
  assert.equal(seed.step(45).entities.thorns[0].ageTicks, 45);
  assert.ok(transformed(seed.draw(), 'scale', 0.675, 0.675));
  const mature = seed.step(45).entities.thorns[0];
  assert.equal(mature.mature, true);
  assert.equal(mature.radius, 63);
  assert.equal(paint(seed.draw(), 'fill', '#baff73').length, 8);
  const g = play('garden:0');
  const bloom = g.until('garden_bloom');
  const thorn = g.snap.entities.thorns[0];
  assert.deepEqual([thorn.ageTicks, thorn.bloomed, thorn.radius], [720, true, 77]);
  assert.equal(paint(g.draw(), 'fill', '#fff0c6').filter((d) => isArc(d, 5)).length, 6);
  assert.ok(g.vfx.particles.some((p) => p.x === bloom.x && p.y === bloom.y));
  assert.equal(g.until('garden_thorn_hit').damage, 12);
  assert.equal(g.snap.entities.thorns.length, 0);
  assert.ok(paint(g.draw(), 'fillText', '#63ed91').some((d) => d.args[0] === '+3'));
});

test('shield wall pulse, parry, flash, directional bash and counter endpoint', () => {
  const g = play('shield:2');
  g.until('wall_bounce', (e) => e.ballId === 1);
  assert.ok(paint(g.draw(), 'stroke', '#fff2ae').some((d) => isArc(d, 45)));
  g.until('shield_block');
  const block = g.draw();
  assert.ok(texts(block).includes('格挡'));
  assert.ok(texts(block).includes('挡 7'));
  assert.ok(paint(block, 'stroke', 'white').some((d) => d.path.length === 6));
  const bash = g.until('shield_bash');
  g.step(15);
  const frame = g.draw();
  assert.ok(transformed(frame, 'rotate', bash.angle));
  assert.ok(transformed(frame, 'translate', 24 + 15 * Math.sin(Math.PI * 15 / 31.2), 0));
  const counter = play('shield:0');
  const target = counter.step(94).balls[1];
  const broken = counter.until('shield_break');
  assert.deepEqual([broken.targetX, broken.targetY], [target.x, target.y]);
  assert.ok(counter.shakes.includes(6));
  assert.ok(paint(counter.draw(), 'fillText', '#ff943a').some((d) => d.args[0].startsWith('−')));
});

test('brew reactions consume a real pool and paint exactly one mix callout with the correct blast', () => {
  for (const [id, variant, text, color, radius, shake, hz, endHz] of [
    ['brew:0', 'red_blue_explode', '爆燃', '#ff5056', 145, 4, 900, 120],
    ['brew:1', 'blue_gold_freeze', '冰封', '#53aaff', 133, 4, 4000, 1500],
    ['brew:2', 'red_gold_extract', '萃取', '#ffda58', 133, 0, 520, 1040],
  ]) {
    const g = play(id);
    assert.equal(g.snap.entities.potions[0].kind, 'potion');
    g.until('brew_mix');
    const blasts = g.events.filter((e) => e.type === 'area_blast');
    assert.equal(blasts.length, 2);
    assert.equal(blasts[0].radius, 55);
    assert.deepEqual([blasts[1].variant, blasts[1].radius, blasts[1].impactPower], [variant, radius, shake]);
    assert.equal(g.shakes.filter((p) => p === 4).length, shake ? 2 : 1);
    assert.equal(g.shakes.filter((p) => p === 2).length, 1);
    assert.equal(tone(g.notes, hz, endHz).length, 1);
    g.step(12);
    const frame = g.draw();
    assert.deepEqual(texts(frame).filter((s) => s === text || s === '投药'), [text]);
    assert.ok(paint(frame, 'stroke', color).some((d) => isArc(d, radius * (1 - 0.75 * 0.85))));
  }
});

test('brew extraction hits beyond its 133px ring but stops at 161px', () => {
  const g = play(arrange(match('brew', 'time', 'time', 'time'), (balls) => {
    const positions = [[100, 200], [300, 200], [460, 200], [300, 361]];
    balls.forEach((b, i) => Object.assign(b, { x: positions[i][0], y: positions[i][1], vx: 0, vy: 0 }));
    Object.assign(balls[0].roleState, { age: 299, phase: 2 });
  }));
  g.step(); // Gold pool at the nearest target.
  const [, , inside, boundary] = g.snap.balls;
  arrange(g.engine, ([caster]) => { caster.roleState.age = 299; });
  const { balls } = g.step(); // Red reagent triggers extraction.
  assert.equal(balls[2].hp, inside.hp - 6);
  assert.equal(balls[3].hp, boundary.hp);
});

test('builder wall shatter and siege emit their own rings and cast audio', () => {
  for (const [id, variant, radius, hz, endHz] of [
    ['builder:1', 'builder_shatter', 128, 1300, 180],
    ['builder:2', 'builder_siege', 165, 700, 90],
  ]) {
    const g = play(id);
    const blast = g.until('area_blast', (e) => e.variant === variant);
    assert.equal(blast.radius, radius);
    assert.equal(blast.impactPower, 4);
    assert.ok(g.vfx.rings.some((r) => r.variant === variant));
    assert.equal(tone(g.notes, hz, endHz).length, 1);
  }
});

test('time dial, three half-second ticks, full trace and lost-health bonus', () => {
  for (const [id, bonus] of [['time:0', 1], ['time:1', 0]]) {
    const g = play(id);
    g.until('time_mark');
    const halfway = g.step(120).entities.timeMarks[0];
    assert.equal(halfway.progress, 0.5);
    assert.ok(transformed(g.draw(), 'rotate', Math.PI));
    const rewind = g.until('time_rewind');
    assert.equal(rewind.extraDamage, bonus);
    assert.equal(texts(g.draw()).includes('回响'), bonus > 0);
    assert.deepEqual(g.events.filter((e) => e.type === 'time_tick').map((e) => e.remainingTicks), [180, 120, 60]);
    assert.equal(tone(g.notes, 1260, 810).length, 3);
    const path = g.vfx.echoes[0].path;
    assert.equal(path.length, 41);
    assert.deepEqual(path[0], [rewind.toX, rewind.toY]);
    assert.deepEqual(path[1], [halfway.path[1].x, halfway.path[1].y]);
    assert.deepEqual(path.at(-1), [rewind.fromX, rewind.fromY]);
  }
});

test('a dead mark target only allows the surviving time caster to heal', () => {
  const g = play(arrange(match('time', 'sword', 'shield'), (balls) => {
    balls[0].roleState.wire = { vertical: true, at: balls[1].x, warm: 0, left: 120 };
    balls.forEach((b) => { b.vx = b.vy = 0; });
  }));
  const mark = g.until('time_mark');
  arrange(g.engine, (balls) => {
    const target = balls.find((b) => b.id === mark.targetId);
    target.hp = 0;
    target.alive = false;
    balls[0].hp -= 12;
  });
  assert.equal(g.step(240).entities.timeMarks.length, 0);
  assert.ok(!g.events.some((e) => e.type === 'time_rewind'));
  assert.equal(g.vfx.echoes.length, 0);
  assert.ok(texts(g.draw()).includes('回溯 +12'));
});

test('vampire wall bonus is in seconds and only reserve spending produces red text', () => {
  const g = play('vampire:1');
  g.until('wall_bounce', (e) => e.ballId === 1);
  assert.equal(g.snap.balls[0].telemetry.bonusSeconds, 1);
  g.until('vampire_bite');
  assert.equal(g.step(60).balls[0].roleState.drainTickCount, 60);
  assert.ok(g.draw().some((d) => d.op === 'stroke' && d.width === 2.5 && isArc(d, 39.5)));
  const spend = play('vampire:3');
  spend.until('vampire_bite');
  assert.ok(paint(spend.draw(), 'fillText', '#ff3449').some((d) => d.args[0] === '血库 +6'));
  const store = play('vampire:2');
  store.until('vampire_drain', (e) => e.reserveBalance > 0);
  assert.ok(!texts(store.draw()).some((s) => s.startsWith('血库 +')));
});

test('magnet disc has ten previous positions, one turnaround and a delayed catch chime', () => {
  const g = play('magnet:0');
  g.until('magnet_launch');
  const disc = g.step(12).entities.missiles.find((m) => m.kind === 'disc');
  assert.equal(disc.tail.length, 10);
  assert.notDeepEqual(disc.tail[0], disc.tail.at(-1));
  assert.ok(paint(g.draw(), 'fill', '#b3b9c2').some((d) => isArc(d, 15)));
  const lock = g.until('magnet_lock');
  assert.equal(tone(g.notes, 1440, 340).length, 1);
  assert.equal(tone(g.notes, 740, 1240).length, 0);
  const target = g.snap.balls.find((b) => b.id === lock.targetId);
  assert.equal(g.vfx.texts.find((t) => t.text === '磁锁 −1秒').x, target.x);
  g.until('magnet_catch');
  assert.ok(g.vfx.texts.some(t => t.text === '接刃 −1.5秒'));
  assert.equal(tone(g.notes, 740, 1240).length, 1);
});

test('picker demos stage real ghost wisps, vampire mimic healing and guaranteed mirror swap', () => {
  const ghost = play('ghost:2');
  assert.equal(ghost.snap.balls[0].status.phasedTicks, 110);
  assert.equal(paint(ghost.draw(), 'stroke', '#bfffea60').length, 4);
  ghost.until('ghost_wisp');
  const wisp = ghost.snap.entities.shards.find((s) => s.kind === 'wisp');
  assert.ok(transformed(ghost.draw(), 'translate', wisp.x, wisp.y));
  const mirror = play('mirror:0');
  const before = mirror.snap.balls[0].hp;
  assert.equal(mirror.until('mirror_summon').mimicRoleKey, 'vampire');
  assert.ok(mirror.snap.balls[0].hp > before);
  assert.ok(texts(mirror.draw()).some((s) => /^\+\d+$/.test(s)));
  assert.equal(play('mirror:3').until('mirror_swap').ballId, 1);
});

test('all 186 previews have deterministic staging and deliver initial events exactly once', () => {
  const scenarios = ROLE_CATALOG.flatMap((role) => listScenarios(role.key));
  assert.equal(scenarios.length, 186);
  for (const { id } of scenarios) {
    const engine = MatchEngine.createScenarioEngine(id);
    const other = MatchEngine.createScenarioEngine(id, { seed: 42 });
    const positions = (e) => e.snapshot().balls.map(({ x, y, vx, vy }) => [x, y, vx, vy]);
    assert.deepEqual(positions(engine), positions(other), id);
    assert.deepEqual(engine.drainEvents().map((e) => e.type), ['round_start'], id);
    assert.deepEqual(engine.drainEvents(), []);
  }
  assert.deepEqual(play('frost:0').snap.balls.map(({ x, y, vx, vy }) => [x, y, vx, vy]),
    [[112, 110, 58, 0], [435, 110, -48, 0]]);
  for (const id of ['charm:0', 'charm:2', 'charm:3']) play(id).until('charm_heartbreak');
  for (const id of ['gravity:1', 'gravity:2']) play(id).until('gravity_well_collapse');
  play('mirror:2').until('mirror_shatter');
  play('tide:1').until('tide_wave', (e) => e.direction < 0);
  play('portal:2').until('portal_resonate');
  play('frost:2').until('frost_shatter');
});

test('browser boot, reset, rematch and configure refresh the seed while explicit seeds replay', (t) => {
  // Use a reproducible sequence so a random collision cannot make this test flaky.
  let draw = 0;
  t.mock.method(Math, 'random', () => (++draw % 97) / 97);
  const first = boot(null);
  const second = boot(null);
  const fixed = boot(null, { seed: 42 });
  t.after(() => [first, second, fixed].forEach((app) => app.destroy()));
  const positions = (app) => app.getSnapshot().balls.map(({ x, y }) => [x, y]);
  const seeds = [];
  const starts = [];
  function record(app) {
    seeds.push(app.controller.engine.config.seed);
    starts.push(JSON.stringify(positions(app)));
  }
  record(first);
  record(second);
  first.controller.resetMatch();
  record(first);
  first.controller.resetMatch();
  record(first);
  const configure = { type: 'configure', width: 1000, height: 520, seats: [{ roleKey: 'sword' }, { roleKey: 'vampire' }] };
  first.dispatch(configure);
  record(first);
  assert.equal(new Set(seeds).size, 5);
  assert.equal(new Set(starts).size, 5);
  first.dispatch({ ...configure, seed: 42 });
  first.dispatch({ type: 'start' });
  fixed.dispatch({ type: 'start' });
  const initial = fixed.getSnapshot();
  assert.deepEqual(first.getSnapshot(), initial);
  fixed.controller.resetMatch();
  assert.deepEqual(fixed.getSnapshot(), initial);
  assert.deepEqual(first.dispatch({ type: 'step', ticks: 240 }), fixed.dispatch({ type: 'step', ticks: 240 }));
  assert.throws(() => first.dispatch({ type: 'reset', seed: -1 }), /seed/);
});

test('controller consumes returned start and step events as well as queued events', (t) => {
  const app = boot(null, { seed: 42 });
  t.after(() => app.destroy());
  const { engine, mainVfx } = app.controller;
  mainVfx.emitText({ x: 100, y: 50 }, 'old', 'white', app.getSnapshot());
  app.dispatch({ type: 'start' });
  assert.equal(mainVfx.texts.length, 0);
  app.dispatch({ type: 'loadScenario', scenarioId: 'sword:1' });
  const drain = engine.drainEvents.bind(engine);
  let drains = 0;
  t.mock.method(engine, 'drainEvents', () => {
    const batch = drain();
    if (++drains === 2) batch.push({ type: 'sword_tier_up', tick: 73, ballId: 1, tier: 1, stacks: 5 });
    return batch;
  });
  const consume = t.mock.method(mainVfx, 'consume');
  app.dispatch({ type: 'step', ticks: 73 });
  assert.equal(mainVfx.swings.length, 1);
  assert.equal(consume.mock.calls.length, 1);
  assert.equal(consume.mock.calls[0].arguments[0].at(-1).type, 'sword_tier_up');
});

test('a seven-hop chain has a single cast, delayed final arc and one primary spark', () => {
  const g = play(arrange(match('lightning', ...Array(7).fill('time')), (balls) => {
    balls[0].roleState.storm = 899;
    balls.forEach((b, i) => Object.assign(b, { x: 70 + 110 * i, y: 230, vx: 0, vy: 0 }));
  }));
  const strike = g.until('lightning_strike');
  assert.equal(g.events.filter((e) => e.type === 'lightning_strike').length, 1);
  assert.deepEqual(strike.hops, [2, 3, 4, 5, 6, 7, 8]);
  assert.equal(g.vfx.arcs.length, 7);
  assert.ok(g.vfx.arcs.every((a, i) => a.ownerId === 1 && a.hop === i && close(a.duration, 0.44 + 0.07 * i)));
  assert.equal(texts(g.draw()).filter((s) => s === '带电').length, 1);
  assert.equal(tone(g.notes, 4600, 240).length, 1);
  g.step(61);
  assert.ok(transformed(g.draw(), 'translate', 730, 230));
  assert.ok(paint(g.draw(), 'stroke', '#ffdc21').length);
  const spark = play('lightning:2');
  const detonate = spark.until('lightning_spark_detonate');
  const bolt = spark.vfx.arcs.at(-1);
  assert.deepEqual([bolt.ownerId, bolt.x, bolt.y, bolt.X, bolt.Y],
    [1, detonate.x, detonate.y - 60, detonate.x, detonate.y]);
  assert.ok(paint(spark.draw(), 'stroke', '#ffdc21').some((d) =>
    d.path.some(([op, x]) => op === 'lineTo' && x === 60)));
});

test('plague casts once per new target and isolates each owner, including after death', () => {
  const g = play('plague:2');
  const mutation = g.until('plague_mutate');
  assert.equal(mutation.targetId, 3);
  assert.equal(g.events.filter((e) => e.type === 'plague_infect').length, 0);
  assert.deepEqual(texts(g.draw()).filter((s) => ['感染', '变异'].includes(s)), ['变异']);
  assert.equal(g.shakes.length, 1);
  const multi = play(arrange(match('plague', 'plague', 'time', 'time'), (balls) => {
    balls[0].roleState.hits = { 3: 580 };
    balls[1].roleState.hits = { 4: 420 };
  }));
  multi.step();
  const rings = () => multi.draw().filter((d) => d.op === 'stroke' && d.width === 2 && isArc(d, 37));
  assert.equal(rings().length, 2);
  arrange(multi.engine, ([first]) => { first.hp = 0; first.alive = false; });
  const snap = multi.step();
  assert.equal(snap.balls[2].status.plagueTicks, 0);
  assert.equal(snap.balls[3].status.plagueTicks, 418);
  assert.equal(rings().length, 1);
});

test('only a high-speed head-on bee crush shows 撞散, and split promotes the original ball ID', () => {
  const sting = play('hive:1');
  sting.until('hive_sting');
  assert.ok(!texts(sting.draw()).includes('撞散'));
  const crush = play('hive:2');
  crush.until('deployable_destroyed', (e) => e.entityKind === 'bee');
  assert.ok(texts(crush.draw()).includes('撞散'));
  const split = play('split:2');
  const ev = split.until('split_succeed');
  assert.equal(ev.successorId, ev.predecessorId);
  assert.ok(split.events.some((e) => e.type === 'trail_reset' && e.reason === 'split_succeed'));
  assert.ok(split.vfx.trails.get(ev.successorId).length <= 1);
  assert.ok(texts(split.draw()).includes('接替'));
});

test('wall charge pitch, jackpot chimes, gust hit shake and trap bursts match simulation timing', () => {
  for (const [role, state, startHz] of [
    ['lightning', { storm: 400, n: 2 }, 572],
    ['wind', { cool: 220, n: 2 }, 540],
    ['rock', { cool: 320 }, 166],
  ]) {
    const g = play(arrange(match(role, 'time'), ([b]) => {
      Object.assign(b, { x: 28, vx: -320 });
      Object.assign(b.roleState, state);
    }));
    assert.equal(g.until('wall_bounce').stacks, 2);
    assert.ok(g.notes.some(([from]) => from === startHz));
  }
  const dice = play('dice:7');
  dice.step(180);
  assert.deepEqual(dice.notes.filter(([, to]) => to === 1760).map(([from]) => from),
    [0, 1, 2].map((round) => 880 * 2 ** (round / 4)));
  const wind = play('wind:0');
  wind.until('wind_gust_burst');
  assert.ok(!wind.shakes.includes(2));
  wind.until('skill_hit');
  assert.ok(wind.shakes.includes(2));
  const slam = wind.until('wind_wall_slam');
  assert.equal(wind.vfx.wallSlams[0].ownerId, slam.ownerId);
  const charm = play('charm:1');
  charm.step();
  assert.equal(charm.vfx.particles.filter((p) => p.color === '#ff78be').length, 12);
  assert.ok(texts(charm.draw()).includes('心结'));
});

test('absorbed and deflected hits retain cues without phantom damage', () => {
  for (const [id, kind, hz, power] of [
    ['portal:0', 'portal_beam', 1050, 5],
    ['magnet:0', 'magnet_outbound', 1170, 3],
    ['ember:0', 'ember_burn', 185, 2],
    ['dice:4', 'dice_steal', 780, 2],
  ]) {
    // Magnet adds 95% of the current shield to its base hit, so 100 would still lose 7 HP.
    for (const defense of [{ shield: 300 }, { furyUntil: 480 }]) {
      const g = play(arrange(MatchEngine.createScenarioEngine(id), ([, target]) => Object.assign(target, defense)));
      g.until('skill_hit', (e) => e.kind === kind);
      assert.ok(g.events.some((e) => e.type === (defense.shield ? 'shield_block' : 'invulnerable_deflect')), kind);
      assert.ok(!g.events.some((e) => e.type === 'damage' && e.kind === kind), kind);
      assert.ok(g.notes.some(([from]) => from === hz), kind);
      assert.ok(g.shakes.includes(power), kind);
      if (kind === 'dice_steal') assert.equal(g.vfx.rays.length, 1);
      if (kind === 'ember_burn') assert.ok(texts(g.draw()).includes('灼烧'));
    }
  }
  const rage = play('rage:3');
  const deflect = rage.until('invulnerable_deflect');
  const ball = rage.snap.balls.find((b) => b.id === deflect.targetId);
  assert.ok(!rage.vfx.texts.some((t) => t.text === '−1' && close(t.x, ball.x)));
});

test('owner-bound effects are removed on elimination without reporting bee crushes', () => {
  for (const [id, ticks, collection] of [
    ['dice:5', 45, 'boulders'], ['time:0', 50, 'timeMarks'], ['magnet:0', 50, 'missiles'],
    ['hive:1', 50, 'missiles'], ['hive:1', 110, 'honey'], ['ember:0', 30, 'flames'], ['brew:3', 65, 'missiles'],
  ]) {
    const g = play(id);
    assert.ok(g.step(ticks).entities[collection].length, id);
    arrange(g.engine, ([owner, other]) => {
      Object.assign(owner, { hp: 1, shield: 0, x: 140, y: 110, vx: 320, vy: 0 });
      Object.assign(other, { x: 195, y: 110, vx: -320, vy: 0 });
    });
    g.until('ball_eliminated', (e) => e.ballId === 1);
    assert.ok(!g.snap.entities[collection].some((record) => record.ownerId === 1), id);
    assert.ok(!g.events.some((e) => e.type === 'deployable_destroyed' && e.entityKind === 'bee'), id);
  }
});

test('frozen brew keeps its flight fraction and the dice overlay stays below the top wall', () => {
  const brew = play('brew:3');
  const start = brew.step(60).entities.missiles[0].progress;
  arrange(brew.engine, ([caster]) => { caster.frozenTicks = 40; });
  assert.equal(brew.step(20).entities.missiles[0].progress, start);
  const dice = play(arrange(MatchEngine.createScenarioEngine('dice:5'), ([b]) => { b.y = 28; }));
  dice.until('dice_roll');
  for (const remaining of [600, 599]) {
    const actor = dice.snap.balls[0];
    assert.equal(actor.telemetry.rollTicksRemaining, remaining);
    const frame = dice.draw();
    assert.ok(transformed(frame, 'translate', actor.x, actor.y + 46));
    assert.ok(!transformed(frame, 'translate', actor.x, actor.y - 53));
    dice.step();
  }
});

test('分裂者群战双发沿两条独立弹道飞行', () => {
  const g = play('split:0');
  const twins = g.step(55).entities.shards.filter((s) => s.n === 7);
  assert.equal(twins.length, 2);
  assert.notEqual(twins[0].vy, twins[1].vy);
  const frame = g.draw();
  for (const shot of twins) assert.ok(transformed(frame, 'translate', shot.x, shot.y));
});

test('演示木桩为带生命数字的白球，焚环沿命中区域起火、上升并熄灭', () => {
  const g = play('ember:1');
  const initial = g.draw();
  assert.equal(paint(initial, 'fill', '#ffffff').filter((c) => isArc(c, 28)).length, 1);
  assert.ok(texts(initial).includes('100'));
  const loop = g.until('ember_loop_detonate');
  assert.deepEqual(loop.affectedIds, [2]);
  assert.ok(!texts(g.draw()).includes('100'), '受伤后数字随之减少');
  const tongues = () => paint(g.draw(), 'fill', '#fff19b');
  const first = tongues();
  assert.ok(first.length > loop.polygon.length);
  g.step(22);
  assert.notDeepEqual(tongues()[0].path, first[0].path);
  g.step(90);
  assert.equal(tongues().length, 0);
});
