// 端到端集成测试（阶段 2.2 集成）：真实 MatchEngine × 真实场景 × 真实客户端组件，
// 在 mock DOM / 严格 mock Canvas2D 上全链路推进。
// 断言口径：
// - 全部 27 角色 × 全部 97 场景推进零异常、零 NaN/undefined（严格 ctx 拦截任何流入
//   绘制调用的非有限数或坏字符串，HUD/Demo 徽章文本逐帧扫描）；
// - 全部 18 类实体集合至少非空出现一次并被渲染管线干净消费（字段名对齐回归）；
// - 全部 80 种协议事件注入 VFX/音频/震屏三大消费者零异常；
// - 选角预览引擎与主对局完全隔离（主局暂停、预览推进、关闭恢复、零污染）；
// - 浏览器环境（document+#arena）自动挂载，Node 环境导入无副作用。
import test from 'node:test';
import assert from 'node:assert/strict';

import { MatchEngine } from '../src/engine/MatchEngine.js';
import { SCENARIOS } from '../src/engine/scenarios/presets.js';
import { ROLE_CATALOG } from '../src/config/catalog.js';
import { ENTITY_COLLECTIONS } from '../src/protocol/snapshot.js';
import { EVENT_TYPES, EVENT_PAYLOAD_FIELDS } from '../src/protocol/events.js';
import { boot } from '../src/main.js';
import { RoleVisualRegistry } from '../src/client/roles/index.js';
import { ClientVfxStore } from '../src/client/vfx/store.js';
import { AudioConsumer } from '../src/client/audio/consumer.js';
import { FeedbackConsumer } from '../src/client/feedback/consumer.js';
import { ArenaRenderer } from '../src/client/render/scene.js';
import { SpriteCache } from '../src/client/render/sprites.js';
import { DEFAULT_VISUAL_FLAGS } from '../src/client/design/visual-flags.js';

const BAD_TEXT_RE = /undefined|NaN/;

// ── 严格 mock Canvas2D：任何非有限数 / 坏字符串 / 未定义实参都是失败 ──

const NUMERIC_STYLE_PROPS = new Set(['globalAlpha', 'lineWidth', 'lineDashOffset', 'miterLimit', 'shadowBlur', 'shadowOffsetX', 'shadowOffsetY']);
const STRING_STYLE_PROPS = new Set(['fillStyle', 'strokeStyle', 'font', 'shadowColor', 'lineCap', 'lineJoin']);
// 真实 Canvas2D 的属性默认值（spec）：属性读取必须返回数值/字符串，否则
// `ctx.globalAlpha *= x` 这类读改写在 mock 下会变成 NaN——那是 mock 伪影，不是产品缺陷。
const NUMERIC_DEFAULTS = new Map([
  ['globalAlpha', 1],
  ['lineWidth', 1],
  ['lineDashOffset', 0],
  ['miterLimit', 10],
  ['shadowBlur', 0],
  ['shadowOffsetX', 0],
  ['shadowOffsetY', 0],
]);
const STRING_DEFAULTS = new Map([
  ['fillStyle', '#000000'],
  ['strokeStyle', '#000000'],
  ['font', '10px sans-serif'],
  ['shadowColor', 'rgba(0, 0, 0, 0)'],
  ['lineCap', 'butt'],
  ['lineJoin', 'miter'],
]);

function assertCleanValue(value, where) {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${where}: non-finite number ${value} reached the canvas`);
    return;
  }
  if (typeof value === 'string') {
    assert.doesNotMatch(value, BAD_TEXT_RE, `${where}: bad string "${value}" reached the canvas`);
    return;
  }
  assert.notEqual(value, undefined, `${where}: undefined argument reached the canvas`);
}

function createStrictCtx(errorLog, label) {
  const values = new Map();
  const stateStack = []; // save()/restore() 的状态快照，与真实 Canvas2D 语义一致
  const gradient = {
    addColorStop: (offset, color) => {
      assertCleanValue(offset, `${label}.addColorStop(offset)`);
      assertCleanValue(color, `${label}.addColorStop(color)`);
    },
  };
  const calls = new Set();
  const target = {};
  return new Proxy(target, {
    get(_obj, prop) {
      if (prop === 'canvas') return { width: 1000, height: 520 };
      if (typeof prop !== 'string') return undefined;
      if (prop === 'measureText') {
        return (text) => {
          assertCleanValue(text, `${label}.measureText`);
          return { width: 16 };
        };
      }
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
        return (...args) => {
          args.forEach((arg, i) => assertCleanValue(arg, `${label}.${prop}[${i}]`));
          return gradient;
        };
      }
      if (prop === 'createPattern') return () => null;
      // 数值/字符串样式是属性不是方法：返回真实默认值，读改写才不会得到 NaN。
      if (NUMERIC_STYLE_PROPS.has(prop) || STRING_STYLE_PROPS.has(prop)) {
        if (values.has(prop)) return values.get(prop);
        return NUMERIC_DEFAULTS.get(prop) ?? STRING_DEFAULTS.get(prop);
      }
      if (prop === 'save') {
        return () => {
          stateStack.push(new Map(values));
        };
      }
      if (prop === 'restore') {
        return () => {
          const snapshot = stateStack.pop();
          if (snapshot) {
            values.clear();
            for (const [k, v] of snapshot) values.set(k, v);
          }
        };
      }
      return (...args) => {
        calls.add(prop);
        args.forEach((arg, i) => {
          assertCleanValue(arg, `${label}.${prop}()[${i}]`);
          if (Array.isArray(arg)) {
            for (const item of arg) assertCleanValue(item, `${label}.${prop}[][]`);
          }
        });
        // 真实浏览器对负半径直接抛 RangeError——渲染器绝不允许产生。
        if ((prop === 'arc' || prop === 'ellipse') && typeof args[2] === 'number') {
          assert.ok(args[2] >= 0, `${label}.${prop}: negative radius ${args[2]}`);
        }
        if (prop === 'ellipse' && typeof args[3] === 'number') {
          assert.ok(args[3] >= 0, `${label}.ellipse: negative radiusY ${args[3]}`);
        }
      };
    },
    set(_obj, prop, value) {
      if (typeof prop !== 'string') return true;
      if (NUMERIC_STYLE_PROPS.has(prop)) {
        if (value !== undefined) {
          assert.ok(Number.isFinite(value), `${label}.${prop}: non-finite ${value}`);
        }
        if (prop === 'globalAlpha') {
          assert.ok(value >= 0 && value <= 1, `${label}.globalAlpha out of range: ${value}`);
        }
      } else if (STRING_STYLE_PROPS.has(prop) && (typeof value === 'string' || value === undefined)) {
        assertCleanValue(value, `${label}.${prop}`);
      }
      values.set(prop, value);
      return true;
    },
  });
}

// ── mock DOM：带 innerHTML → id 挂载的元素与 root ────────────────────

function createMockElement(tagName, id = '', hooks = {}) {
  const attrs = new Map();
  const listeners = new Map();
  const classes = new Set();
  const el = {
    tagName: tagName.toUpperCase(),
    id,
    value: '',
    checked: true,
    disabled: false,
    open: false,
    textContent: '',
    clientWidth: 1000,
    clientHeight: 520,
    width: 1000,
    height: 520,
    dataset: {},
    children: [],
    style: {
      width: '',
      height: '',
      setProperty: () => {},
      getPropertyValue: () => '',
    },
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains: (c) => classes.has(c),
    },
    set className(val) {
      classes.clear();
      for (const part of String(val ?? '').split(/\s+/).filter(Boolean)) classes.add(part);
    },
    get className() {
      return [...classes].join(' ');
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => attrs.get(k) ?? null,
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => listeners.get(type)?.delete(fn),
    dispatchEvent: (event) => {
      const ev = { target: el, preventDefault: () => {}, ...event };
      if (typeof el[`on${ev.type}`] === 'function') el[`on${ev.type}`](ev);
      for (const fn of listeners.get(ev.type) ?? []) fn(ev);
    },
    replaceChildren: (...nodes) => {
      el.children.length = 0;
      el.textContent = nodes.map((node) => typeof node === 'string' ? node : node.textContent).join('');
      for (const node of nodes) if (typeof node !== 'string') el.appendChild(node);
    },
    appendChild: (child) => {
      el.children.push(child);
      if (child?.id && hooks.register) hooks.register(child.id, child);
      return child;
    },
    insertBefore: (child) => {
      el.children.push(child);
      return child;
    },
    closest: (selector) => {
      if (selector === 'dialog') return el._dialog ?? null;
      if (selector.includes('button') && el.tagName === 'BUTTON') return el;
      return null;
    },
    querySelector: (sel) => (sel === 'h2' ? el._h2 ?? null : null),
    querySelectorAll: () => el._stageButtons ?? [],
    showModal: () => {
      el.open = true;
    },
    close: () => {
      el.open = false;
      el.dispatchEvent({ type: 'close' });
    },
    getContext: () => el._ctx ?? null,
    toDataURL: () => 'data:image/png;base64,mock_portrait',
  };
  return el;
}

/** innerHTML setter：把生成片段中出现的 id / data-stage 挂载成可查询元素（HUD/详情面板动态 DOM）。 */
function mountInnerHtml(el, html, register, ctxFactory) {
  for (const match of String(html).matchAll(/id="([^"]+)"/g)) {
    const mountedId = match[1];
    if (register.byId.has(mountedId)) continue;
    const isCanvas = mountedId === 'skill-demo';
    const child = createMockElement(isCanvas ? 'canvas' : 'div', mountedId);
    if (isCanvas) {
      child.width = 1200;
      child.height = 440;
      child._ctx = ctxFactory(`#${mountedId}`);
    }
    register.byId.set(mountedId, child);
  }
  const stageButtons = [];
  for (const match of String(html).matchAll(/data-stage="(\d+)"/g)) {
    const button = createMockElement('button');
    button.dataset.stage = match[1];
    button.dataset.tier = match[1];
    stageButtons.push(button);
  }
  el._stageButtons = stageButtons;
}

function createMockRoot(ctxFactory) {
  const byId = new Map();
  const listeners = new Map();
  const hook = { register: (id, child) => byId.set(id, child) };
  const register = {
    byId,
    add: (tag, id) => {
      const el = createMockElement(tag, id, hook);
      if (id) byId.set(id, el);
      return el;
    },
  };

  const main = register.add('main', 'main');
  const stage = register.add('div', 'stage');
  const arena = register.add('canvas', 'arena');
  arena._ctx = ctxFactory('#arena');
  const hud = register.add('section', 'hud');
  const play = register.add('button', 'play');
  register.add('button', 'reset');
  const settings = register.add('button', 'settings');
  const help = register.add('button', 'help');
  register.add('button', 'sound');
  register.add('path', 'wave');
  register.add('button', 'full');
  register.add('input', 'rate');
  register.add('output', 'rate-value');
  register.add('time', 'timer');

  const options = register.add('dialog', 'options');
  const rules = register.add('dialog', 'rules');
  rules._h2 = createMockElement('h2', '', hook);
  rules._h2.textContent = '本场说明';
  register.add('div', 'role-list');
  register.add('div', 'seats');
  register.add('div', 'cards');
  const detail = register.add('div', 'detail');
  register.add('span', 'seat-count');
  register.add('span', 'active-seat');
  register.add('button', 'apply');
  register.add('span', 'ratio');
  register.add('input', 'wide');
  register.add('input', 'tall');
  register.add('output', 'ow');
  register.add('output', 'oh');
  register.add('button', 'landscape');
  register.add('button', 'portrait');
  register.add('button', 'square');
  const motion = register.add('input', 'motion');
  motion.checked = true;

  const ratio15 = createMockElement('button', '', hook);
  ratio15.dataset.ratio = '1.5';
  const ratio2 = createMockElement('button', '', hook);
  ratio2.dataset.ratio = '2';

  const closeButtons = [];
  for (const dialog of [options, rules]) {
    const button = createMockElement('button', '', hook);
    button._dialog = dialog;
    closeButtons.push(button);
  }

  for (const holder of [hud, detail]) {
    let html = '';
    Object.defineProperty(holder, 'innerHTML', {
      get: () => html,
      set: (val) => {
        html = String(val);
        mountInnerHtml(holder, html, register, ctxFactory);
      },
    });
  }

  const root = {
    activeElement: null,
    fullscreenElement: null,
    fullscreenEnabled: false,
    body: createMockElement('body', '', hook),
    getElementById: (id) => byId.get(id) ?? null,
    createElementNS: (_ns, tag) => createMockElement(tag),
    createElement: (tag) => {
      const el = createMockElement(tag, '', hook);
      if (tag === 'canvas') el._ctx = ctxFactory('created canvas');
      return el;
    },
    querySelector: (sel) => {
      if (sel === 'main') return main;
      if (sel === 'dialog[open]') return options.open ? options : rules.open ? rules : null;
      return null;
    },
    querySelectorAll: (sel) => {
      if (sel === '[data-close]') return closeButtons;
      if (sel === '[data-ratio]') return [ratio15, ratio2];
      if (sel === 'header svg, button svg') return [];
      return [];
    },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => listeners.get(type)?.delete(fn),
    _byId: byId,
    _options: options,
    _rules: rules,
    _ratioButtons: { ratio15, ratio2 },
    _main: main,
    _arena: arena,
  };
  return root;
}

// ── 全局环境 shim（rAF / matchMedia / document） ─────────────────────

function installGlobalShims({ withDocument = false } = {}) {
  const rafCallbacks = [];
  const previous = {
    raf: globalThis.requestAnimationFrame,
    cancelRaf: globalThis.cancelAnimationFrame,
    matchMedia: globalThis.matchMedia,
    document: globalThis.document,
  };
  globalThis.requestAnimationFrame = (callback) => {
    rafCallbacks.push(callback);
    return rafCallbacks.length;
  };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.matchMedia = () => ({ matches: false });
  let documentShim = null;
  if (withDocument) {
    documentShim = {
      getElementById: (id) => (id === 'arena' ? currentAutoBootCanvas ?? null : null),
      createElement: (tag) => createMockElement(tag, '', { register: { byId: new Map() } }),
      querySelectorAll: () => [],
      querySelector: () => null,
    };
    globalThis.document = documentShim;
  }
  return {
    rafCallbacks,
    restore() {
      globalThis.requestAnimationFrame = previous.raf;
      globalThis.cancelAnimationFrame = previous.cancelRaf;
      globalThis.matchMedia = previous.matchMedia;
      if (previous.document === undefined) delete globalThis.document;
      else globalThis.document = previous.document;
    },
  };
}

let currentAutoBootCanvas = null;

/** HUD/Demo 文本全面扫描：任何 undefined/NaN 都是失败。 */
function assertNoBadText(root, label) {
  const containers = ['hud', 'timer', 'play', 'detail', 'demo-state', 'demo-tip', 'role-list', 'active-seat', 'seat-count'];
  for (const id of containers) {
    const el = root.getElementById(id);
    if (!el) continue;
    const text = `${el.innerHTML ?? ''}|${el.textContent ?? ''}`;
    assert.doesNotMatch(text, BAD_TEXT_RE, `${label}: #${id} contains undefined/NaN → ${text.slice(0, 200)}`);
  }
  for (const [id, el] of root._byId.entries()) {
    if (/^[hbs]\d$/.test(id)) {
      assert.doesNotMatch(
        `${el.textContent ?? ''}|${el.innerHTML ?? ''}|${el.style?.width ?? ''}`,
        BAD_TEXT_RE,
        `${label}: #${id} contains undefined/NaN`,
      );
    }
  }
}

/** 每球 telemetry 经 formatTelemetry / formatDemoBadge 渲染必须干净。 */
function assertTelemetryClean(snapshot, label) {
  for (const ball of snapshot.balls) {
    const tel = RoleVisualRegistry.formatTelemetry(ball.roleKey, ball.telemetry);
    assert.doesNotMatch(String(tel), BAD_TEXT_RE, `${label}: telemetry text for ${ball.roleKey}`);
    const badge = RoleVisualRegistry.formatDemoBadge(ball.roleKey, ball.telemetry);
    assert.doesNotMatch(String(badge), BAD_TEXT_RE, `${label}: demo badge for ${ball.roleKey}`);
  }
}

/** 组件级冒烟：真实引擎 → 三大消费者 → 渲染器 → telemetry，全程严格 ctx。 */
function createComponentHarness(label) {
  const canvas = createMockElement('canvas', 'component-canvas');
  const ctx = createStrictCtx([], label);
  canvas._ctx = ctx;
  const visualFlags = DEFAULT_VISUAL_FLAGS;
  const sprites = new SpriteCache();
  return {
    canvas,
    runEngine(engine, { maxTicks, onSnapshot } = {}) {
      const vfx = new ClientVfxStore({ visualFlags });
      const audio = new AudioConsumer({ registry: RoleVisualRegistry });
      const feedback = new FeedbackConsumer({
        vfxStore: vfx,
        addShake: (power) => vfx.addShake?.(power),
        onShake: (power) => vfx.addShake?.(power),
      });
      const renderer = new ArenaRenderer({
        ctx,
        canvas,
        sprites,
        visualFlags,
      });
      const consumeAll = (events, snapshot) => {
        vfx.consume(events, snapshot);
        audio.consume(events, snapshot);
        feedback.consume(events, snapshot);
      };
      let snapshot = engine.snapshot();
      consumeAll(engine.drainEvents(), snapshot);
      vfx.recordSnapshot(snapshot);
      renderer.draw(snapshot, vfx, { motionEnabled: true });
      let stepped = 0;
      while (stepped < maxTicks && snapshot.mode === 'running') {
        const batch = Math.min(30, maxTicks - stepped);
        const result = engine.step(batch);
        stepped += batch;
        snapshot = result.snapshot;
        consumeAll(result.events, snapshot);
        vfx.recordSnapshot(snapshot);
        vfx.tick(batch / 120);
        assertTelemetryClean(snapshot, label);
        renderer.draw(snapshot, vfx, { motionEnabled: true });
        onSnapshot?.(snapshot);
      }
      return snapshot;
    },
  };
}

/** 18 类实体集合出现计数（字段对齐回归：没画过 = 没测过）。 */
function createCollectionTracker() {
  const maxima = new Map(ENTITY_COLLECTIONS.map((kind) => [kind, 0]));
  return {
    observe(snapshot) {
      for (const [kind, records] of Object.entries(snapshot.entities ?? {})) {
        if (maxima.has(kind)) maxima.set(kind, Math.max(maxima.get(kind), records.length));
      }
    },
    assertAllSeen(label) {
      const missing = this.missing();
      assert.deepEqual(
        missing,
        [],
        `${label}: entity collections never populated (field/wiring gap): ${missing.join(', ')}`,
      );
    },
    missing() {
      return ENTITY_COLLECTIONS.filter((kind) => (maxima.get(kind) ?? 0) === 0);
    },
  };
}

// ── ① 全部 80 种事件 × 三大消费者（合成事件全量注入） ─────────────────

test('全部协议事件注入 VFX/音频/震屏三大消费者零异常（全覆盖）', () => {
  const harness = createComponentHarness('synthetic-events');
  const vfx = new ClientVfxStore({ visualFlags: DEFAULT_VISUAL_FLAGS });
  const audio = new AudioConsumer({ registry: RoleVisualRegistry });
  const feedback = new FeedbackConsumer({ vfxStore: vfx });
  const snapshot = {
    tick: 0,
    elapsed: 0,
    width: 1000,
    height: 520,
    mode: 'running',
    balls: [],
    entities: {},
  };
  const defaultValue = (kind) => {
    if (Array.isArray(kind)) return kind[0] === 'number' ? 1 : 'sword';
    if (kind === 'number') return 1;
    if (kind === 'boolean') return false;
    if (kind === 'array') return [];
    return 'sword';
  };
  const special = { kind: 'contact', sourceKind: 'skill', entityKind: 'portal', mixKind: 'red_blue', variant: 'loop', roleKey: 'sword', sourceRoleKey: 'sword' };
  let count = 0;
  for (const [type, fields] of Object.entries(EVENT_PAYLOAD_FIELDS)) {
    const payload = { type };
    for (const [field, kind] of Object.entries(fields)) {
      payload[field] = special[field] ?? defaultValue(kind);
    }
    const events = [payload];
    assert.doesNotThrow(() => vfx.consume(events, snapshot), `ClientVfxStore failed on ${type}`);
    assert.doesNotThrow(() => audio.consume(events, snapshot), `AudioConsumer failed on ${type}`);
    assert.doesNotThrow(() => feedback.consume(events, snapshot), `FeedbackConsumer failed on ${type}`);
    count += 1;
  }
  assert.equal(count, 111);
  assert.equal(Object.values(EVENT_TYPES).length, 111);
});

// ── ② 97 场景 × 真实组件端到端 ───────────────────────────────────────

test('97 场景全量：真实引擎×真实消费者×真实渲染器零异常、零 NaN、18 类实体全数被消费', () => {
  const harness = createComponentHarness('scenario-e2e');
  const tracker = createCollectionTracker();
  // 第一遍按场景契约时长跑（durationSec 语义）；个别实体（如 beams 需要
  // 「球穿门→共鸣→射束」的物理链条）在短场景里自然缺席，第二遍延长到
  // 1500 tick（12.5s）补扫——实体仍由真实引擎产出，字段锚点最强。
  const runSweep = (minTicks) => {
    for (const def of SCENARIOS) {
      const label = `${def.id}（${def.label}）`;
      const engine = MatchEngine.createScenarioEngine(def.id, { seed: 1 });
      const total = Math.max(Math.ceil(def.durationSec * 120) + 24, minTicks);
      let snapshot;
      try {
        snapshot = harness.runEngine(engine, { maxTicks: total, onSnapshot: tracker.observe });
      } catch (err) {
        throw new Error(`scenario ${label}: ${err.message}`, { cause: err });
      }
      tracker.observe(snapshot);
      assert.ok(snapshot.mode === 'running' || snapshot.mode === 'ended', `${label}: 非法终态 ${snapshot.mode}`);
    }
  };
  runSweep(0);
  if (tracker.missing().length > 0) {
    runSweep(1500);
  }
  // 道具不属于任何角色场景，用一局开启道具的真实对局补上。
  const itemMatch = new MatchEngine({ seed: 1, mapKey: 'chaos', items: true, seats: [{ roleKey: 'time' }, { roleKey: 'rock' }] });
  itemMatch.dispatch({ type: 'start' });
  harness.runEngine(itemMatch, { maxTicks: 900, onSnapshot: tracker.observe });
  // BOSS 战同理：从第二阶段开打，岩浆、岩壳、小火山、地脉与震飞都要画到。
  const bossMatch = new MatchEngine({ seed: 1, boss: 'volcano', seats: ['shield', 'snow', 'gravity', 'mimic'].map((roleKey) => ({ roleKey })) });
  bossMatch.dispatch({ type: 'start' });
  const saved = bossMatch.exportState();
  Object.assign(saved.balls.at(-1), { hp: 250 });
  bossMatch.importState(saved);
  harness.runEngine(bossMatch, { maxTicks: 3000, onSnapshot: tracker.observe });
  tracker.assertAllSeen('97 场景、道具对局与 BOSS 战');
});

// ── ③ boot() 主对局端到端：27 角色全配置 + 8 球混战 ──────────────────

test('boot() 真实引擎端到端：27 角色两两配置与 8 球混战全程推进零异常、HUD 文本零 NaN', async () => {
  const shims = installGlobalShims();
  const root = createMockRoot((label) => createStrictCtx([], `boot-main:${label}`));
  let app;
  try {
    app = boot(root);
    assert.equal(app.getSnapshot().mode, 'ready');
    assert.match(root.getElementById('play').textContent, /开始对战/);
    const fighters = root.getElementById('hud').children.filter((el) => el.dataset.role);
    assert.equal(fighters[0].children[0].children[0].textContent, '剑客');
    assert.equal(fighters[1].children[0].children[0].textContent, '吸血鬼');
    assert.equal(root.getElementById('s0').children[0].textContent, '1');
    assert.equal(root.getElementById('s1').children[0].textContent, '3 秒');
    assertNoBadText(root, 'boot 初始 HUD');

    // 规则弹窗：真实 RulesView 只填充场上角色
    root.getElementById('help').onclick();
    assert.equal(root._rules.open, true);
    const roleListHtml = root.getElementById('role-list').innerHTML;
    for (const name of ['剑客', '吸血鬼']) assert.ok(roleListHtml.includes(name), `#role-list missing ${name}`);
    assert.doesNotMatch(roleListHtml, BAD_TEXT_RE);
    root._rules.dispatchEvent({ type: 'click', target: root._rules });
    assert.equal(root._rules.open, false);

    // 27 角色两两配置 + 8 球混战：主循环（tickFrame → step → 消费 → 渲染 → HUD）
    const configs = [];
    for (let i = 0; i < ROLE_CATALOG.length; i++) {
      configs.push([
        { roleKey: ROLE_CATALOG[i].key },
        { roleKey: ROLE_CATALOG[(i + 7) % ROLE_CATALOG.length].key },
      ]);
    }
    configs.push(ROLE_CATALOG.slice(0, 8).map((meta) => ({ roleKey: meta.key })));

    let now = 0;
    for (const [index, seats] of configs.entries()) {
      const label = `config#${index} [${seats.map((s) => s.roleKey).join(',')}]`;
      try {
        app.dispatch({
          type: 'configure',
          width: index === configs.length - 1 ? 1000 : 800,
          height: index === configs.length - 1 ? 520 : 600,
          seats,
        });
        app.dispatch({ type: 'start' });
        assert.equal(app.getSnapshot().mode, 'running', `${label}: 开战后应为 running`);
        for (let frame = 0; frame < 111; frame++) {
          now += 80;
          app.tickFrame(now);
          assertNoBadText(root, `${label} frame#${frame}`);
        }
        assert.ok(app.getSnapshot().tick > 0, `${label}: 主循环必须推进`);
      } catch (err) {
        throw new Error(`${label}: ${err.message}`, { cause: err });
      }
    }
    // 8 球混战 HUD squad 类名与遥测
    assert.match(root.getElementById('hud').className, /squad size-8/);
    const lastSnap = app.getSnapshot();
    assert.equal(lastSnap.balls.length, 8);
    assertTelemetryClean(lastSnap, '8 球混战终态');
  } finally {
    app?.destroy?.();
    shims.restore();
  }
});

// ── ④ 独立预览引擎零污染 ─────────────────────────────────────────────

test('选角预览零污染：主对局暂停、预览独立推进、阶段切换与关闭恢复', async () => {
  const shims = installGlobalShims();
  const root = createMockRoot((label) => createStrictCtx([], `preview:${label}`));
  let app;
  try {
    app = boot(root);
    app.dispatch({ type: 'start' });
    const before = app.getSnapshot();
    assert.ok(before.tick >= 0);

    root.getElementById('settings').onclick();
    assert.equal(root._options.open, true);
    const openedAtTick = app.getSnapshot().tick;
    const openedAtHp = app.getSnapshot().balls.map((b) => b.hp);

    // 对话框打开期间：主对局完全冻结，预览引擎独立推进
    let now = 0;
    let previewTicks = [];
    for (let frame = 0; frame < 90; frame++) {
      now += 80;
      app.tickFrame(now);
      previewTicks.push(app.getPreviewSnapshot()?.tick ?? -1);
      assert.equal(app.getSnapshot().tick, openedAtTick, '主对局必须在对话框打开期间暂停');
    }
    assert.ok(Math.max(...previewTicks) > 0, '预览引擎必须独立推进');
    const previewSnap = app.getPreviewSnapshot();
    assert.equal(previewSnap.width, 600, '预览场地 600×220（场景口径）');
    assert.equal(previewSnap.height, 220);
    assert.notEqual(previewSnap.tick, app.getSnapshot().tick, '预览与主对局是不同引擎实例');
    assertNoBadText(root, '预览 HUD/Demo');
    assert.doesNotMatch(root.getElementById('demo-state').textContent, BAD_TEXT_RE);

    // 主对局状态零污染（血量、模式、球体集合不变）
    const duringSnap = app.getSnapshot();
    assert.equal(duringSnap.mode, 'running');
    assert.deepEqual(duringSnap.balls.map((b) => b.hp), openedAtHp);

    // 阶段切换：按钮驱动预览场景切换
    const stageButtons = root.getElementById('detail')._stageButtons;
    assert.ok(stageButtons.length >= 1, 'sword 至少一个演示阶段');
    if (stageButtons.length > 1) {
      stageButtons[1].onclick();
      assert.equal(app.controller.preview.stageIndex, 1);
      assert.ok(app.getPreviewSnapshot().tick >= 0);
    }

    // 关闭对话框：预览销毁、主对局恢复推进
    root._options.close();
    assert.equal(app.controller.preview, null, '关闭后预览引擎必须销毁');
    assert.equal(app.getPreviewSnapshot(), null);
    const resumeTick = app.getSnapshot().tick;
    now += 80;
    app.tickFrame(now);
    assert.ok(app.getSnapshot().tick > resumeTick, '关闭后主对局必须恢复推进');
    assertNoBadText(root, '恢复后 HUD');
  } finally {
    app?.destroy?.();
    shims.restore();
  }
});

// ── ⑤ 选角应用全流程（真实引擎 configure→start→推进） ────────────────

test('选角应用全流程：加席选人并开战，3 球混战真实推进', async () => {
  const shims = installGlobalShims();
  const root = createMockRoot((label) => createStrictCtx([], `apply:${label}`));
  let app;
  try {
    app = boot(root);
    root.getElementById('settings').onclick();
    assert.equal(root._options.open, true);

    const clickCards = (roleKey) =>
      root.getElementById('cards').onclick({ target: { closest: () => ({ dataset: { role: roleKey } }) } });
    const clickSeats = (dataset) =>
      root.getElementById('seats').onclick({ target: { closest: () => ({ dataset }) } });

    clickCards('gravity');
    clickSeats({ add: '' });
    assert.equal(root.getElementById('seat-count').textContent, '3 / 8 人');
    root.getElementById('apply').onclick();
    assert.equal(root._options.open, false);

    const snap = app.getSnapshot();
    assert.deepEqual(
      snap.balls.map((b) => b.roleKey),
      ['sword', 'vampire', 'gravity'],
    );
    assert.equal(snap.mode, 'running', '应用后立即开战');

    let now = 0;
    for (let frame = 0; frame < 60; frame++) {
      now += 80;
      app.tickFrame(now);
    }
    assert.ok(app.getSnapshot().tick > 0);
    assertNoBadText(root, '3 球混战 HUD');
    assertTelemetryClean(app.getSnapshot(), '3 球混战 telemetry');
  } finally {
    app?.destroy?.();
    shims.restore();
  }
});

// ── ⑥ 浏览器自动挂载 ─────────────────────────────────────────────────

test('浏览器自动挂载：document+#arena 存在时导入 main.js 自动 boot；Node 导入无副作用', async () => {
  // Node 环境（无 document）：导入不产生副作用
  const shimsPlain = installGlobalShims();
  try {
    const mod = await import('../src/main.js');
    assert.equal(typeof mod.boot, 'function');
    assert.deepEqual(shimsPlain.rafCallbacks, [], '无 document 时不得启动 rAF 循环');
  } finally {
    shimsPlain.restore();
  }

  // 浏览器环境：document.getElementById('arena') 命中 → 自动 boot 并调度首帧
  const shimsBrowser = installGlobalShims({ withDocument: true });
  try {
    currentAutoBootCanvas = createMockElement('canvas', 'arena');
    currentAutoBootCanvas._ctx = createStrictCtx([], 'autoboot');
    await import('../src/main.js?autoboot=1');
    assert.ok(shimsBrowser.rafCallbacks.length >= 1, '自动挂载必须调度 rAF 首帧');
    // 手动驱动一帧：默认 1000×520 场地正常渲染
    for (const callback of shimsBrowser.rafCallbacks.splice(0)) callback(16);
  } finally {
    currentAutoBootCanvas = null;
    shimsBrowser.restore();
  }
});
