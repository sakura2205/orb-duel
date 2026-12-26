import test from 'node:test';
import assert from 'node:assert/strict';

import { ROLE_BY_KEY, ROLE_CATALOG } from '../../src/config/catalog.js';
import {
  ARENA_SIZE_MAX,
  ARENA_SIZE_MIN,
  ARENA_SIZE_STEP,
  DEFAULT_ARENA_HEIGHT,
  DEFAULT_ARENA_WIDTH,
} from '../../src/config/constants.js';
import { COMMAND_TYPES } from '../../src/protocol/commands.js';
import { EVENT_TYPES, createEvent } from '../../src/protocol/events.js';
import { createBallSnapshot, createSnapshot } from '../../src/protocol/snapshot.js';
import { ROLE_PALETTE } from '../../src/client/design/palette.js';
import { mountApp } from '../../src/client/app.js';
import { MatchEngine } from '../../src/engine/MatchEngine.js';

function createMockElement(tagName, id = '') {
  const attrs = new Map();
  const listeners = new Map();
  const classes = new Set();
  const styleProps = new Map();
  const el = {
    tagName: tagName.toUpperCase(),
    id,
    value: '',
    checked: true,
    disabled: false,
    open: false,
    textContent: '',
    innerHTML: '',
    clientWidth: 1000,
    clientHeight: 520,
    width: 1000,
    height: 520,
    dataset: {},
    children: [],
    style: {
      width: '',
      height: '',
      setProperty: (k, v) => styleProps.set(k, v),
      getPropertyValue: (k) => styleProps.get(k) ?? '',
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
      return child;
    },
    closest: (selector) => {
      if (selector === 'dialog') return el._dialog ?? null;
      if (selector.includes('button') && el.tagName === 'BUTTON') return el;
      return null;
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    showModal: () => {
      el.open = true;
    },
    close: () => {
      el.open = false;
      el.dispatchEvent({ type: 'close' });
    },
    getContext: () => ({
      clearRect: () => {},
      fillRect: () => {},
      strokeRect: () => {},
      save: () => {},
      restore: () => {},
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      transform: () => {},
      setTransform: () => {},
      setLineDash: () => {},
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
      fillText: () => {},
      strokeText: () => {},
      drawImage: () => {},
      createRadialGradient: () => ({ addColorStop: () => {} }),
    }),
    toDataURL: () => 'data:image/png;base64,mock_portrait',
  };
  return el;
}

function createMockRoot({ withTitle = false } = {}) {
  const byId = new Map();
  const listeners = new Map();
  const register = (tag, id) => {
    const el = createMockElement(tag, id);
    const origAppend = el.appendChild;
    el.appendChild = (child) => {
      if (child?.id) byId.set(child.id, child);
      return origAppend(child);
    };
    if (id) byId.set(id, el);
    return el;
  };

  const main = register('main', 'main');
  const stage = register('div', 'stage');
  const arena = register('canvas', 'arena');
  const hud = register('section', 'hud');
  const play = register('button', 'play');
  const reset = register('button', 'reset');
  const settings = register('button', 'settings');
  const help = register('button', 'help');
  const sound = register('button', 'sound');
  const wave = register('path', 'wave');
  const full = register('button', 'full');
  register('input', 'full-toggle');
  register('input', 'rate');
  register('output', 'rate-value');

  const title = withTitle ? register('dialog', 'title') : null;
  if (withTitle) {
    for (const name of ['continue', 'start', 'random', 'relay', 'boss', 'codex', 'settings']) register('button', `title-${name}`);
    for (const name of ['backdrop', 'fighters']) register('canvas', `title-${name}`);
    register('button', 'rematch');
    for (const name of ['resume', 'random', 'relay', 'boss', 'settings', 'title']) register('button', `menu-${name}`);
    for (const name of ['relay', 'boss']) register('dialog', name);
    for (const name of ['boss-random', 'boss-pick']) register('button', name);
    register('div', 'boss-intro');
    register('p', 'boss-hp');
    register('button', 'relay-start');
    for (const name of ['relay-teams', 'relay-size', 'boss-size', 'brawl-min', 'brawl-max']) register('input', name);
  }
  const matchMenu = withTitle ? register('dialog', 'match-menu') : null;
  const options = register('dialog', 'options');
  const rules = register('dialog', 'rules');
  const roleList = register('div', 'role-list');
  const seats = register('div', 'seats');
  const cards = register('div', 'cards');
  const detail = register('div', 'detail');
  const seatCount = register('span', 'seat-count');
  const activeSeat = register('span', 'active-seat');
  const apply = register('button', 'apply');
  const ratio = register('span', 'ratio');
  const wide = register('input', 'wide');
  const tall = register('input', 'tall');
  const ow = register('output', 'ow');
  const oh = register('output', 'oh');
  const landscape = register('button', 'landscape');
  const portrait = register('button', 'portrait');
  const square = register('button', 'square');
  const motion = register('input', 'motion');
  motion.checked = true;

  const ratio15 = createMockElement('button');
  ratio15.dataset.ratio = '1.5';
  const ratio2 = createMockElement('button');
  ratio2.dataset.ratio = '2';

  const closeOpt = createMockElement('button');
  closeOpt._dialog = options;
  const closeRules = createMockElement('button');
  closeRules._dialog = rules;

  // Dynamic elements written inside detail/hud
  const timer = register('time', 'timer');
  const demoState = register('strong', 'demo-state');
  const demoTip = register('div', 'demo-tip');
  const autoStage = register('button', 'auto-stage');
  const replay = register('button', 'replay');
  const skillDemo = register('canvas', 'skill-demo');
  skillDemo.width = 1200;
  skillDemo.height = 440;
  for (let i = 0; i < 8; i++) {
    register('span', `h${i}`);
    register('div', `b${i}`);
    register('div', `s${i}`);
  }

  let stageButtons = [];
  let detailHtml = '';
  detail.querySelectorAll = (sel) => {
    if (sel.includes('data-stage') || sel.includes('data-tier')) return stageButtons;
    return [];
  };
  Object.defineProperty(detail, 'innerHTML', {
    get: () => detailHtml,
    set: (val) => {
      detailHtml = String(val);
      const matches = [...detailHtml.matchAll(/data-stage="(\d+)"/g)];
      stageButtons = matches.map((m) => {
        const b = createMockElement('button');
        b.dataset.stage = m[1];
        b.dataset.tier = m[1];
        return b;
      });
    },
  });

  let createdPortraitCanvases = 0;
  let fullscreenRequested = false;

  const root = {
    activeElement: null,
    fullscreenElement: null,
    fullscreenEnabled: true,
    documentElement: {
      requestFullscreen: () => {
        fullscreenRequested = true;
        return Promise.reject(new Error('not in user gesture'));
      },
    },
    exitFullscreen: () => Promise.resolve(),
    body: createMockElement('body'),
    getElementById: (id) => byId.get(id) ?? null,
    createElementNS: (_ns, tag) => createMockElement(tag),
    createElement: (tag) => {
      const el = createMockElement(tag);
      if (tag === 'canvas') createdPortraitCanvases += 1;
      return el;
    },
    querySelector: (sel) => {
      if (sel === 'main') return main;
      if (sel === 'dialog[open]') return [title, matchMenu, options, rules].find((dialog) => dialog?.open) ?? null;
      return null;
    },
    querySelectorAll: (sel) => {
      if (sel === '[data-close]') return [closeOpt, closeRules];
      if (sel === '[data-ratio]') return [ratio15, ratio2];
      if (sel === '[data-stage]' || sel === '[data-tier]') return stageButtons;
      return [];
    },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => listeners.get(type)?.delete(fn),
    dispatchFullscreenChange: () => {
      for (const fn of listeners.get('fullscreenchange') ?? []) fn();
    },
    dispatchKeyDown: (event) => {
      let prevented = false;
      const ev = { preventDefault: () => { prevented = true; }, ...event };
      for (const fn of listeners.get('keydown') ?? []) fn(ev);
      return prevented;
    },
    _byId: byId,
    _ratioButtons: { ratio15, ratio2 },
    _getStageButtons: () => stageButtons,
    _getCreatedPortraitCanvases: () => createdPortraitCanvases,
    _wasFullscreenRequested: () => fullscreenRequested,
  };
  return root;
}

function makeTelemetry(roleKey, tick) {
  const base = {
    sword: { kind: 'sword', stacks: tick > 0 ? 5 : 0, attack: tick > 0 ? 22 : 1, tier: tick > 0 ? 1 : 0 },
    vampire: { kind: 'vampire', biting: false, targetSeconds: 0, bonusSeconds: 0, reserve: 2 },
    shield: { kind: 'shield', shield: 6, bashDamage: 14 },
    dice: { kind: 'dice', face: 5, rollTicksRemaining: 300, shield: 11 },
  };
  // 「＋」与随机乱斗会抽到任意角色，其余角色取真实引擎的初始遥测。
  return base[roleKey] ?? new MatchEngine({ seats: [{ roleKey }, { roleKey: 'sword' }] }).snapshot().balls[0].telemetry;
}

function createMockEngineFactory() {
  const dispatched = [];
  const createEngine = ({ width = DEFAULT_ARENA_WIDTH, height = DEFAULT_ARENA_HEIGHT, seats = [{ roleKey: 'sword' }, { roleKey: 'vampire' }] } = {}) => {
    let w = width;
    let h = height;
    let currentSeats = seats.map((s) => ({ ...s }));
    let tick = 0;
    let mode = 'ready';
    let events = [];

    const makeSnap = () =>
      createSnapshot({
        tick,
        elapsed: tick / 120,
        width: w,
        height: h,
        mode,
        balls: currentSeats.map((s, i) => {
          const meta = ROLE_BY_KEY[s.roleKey];
          return createBallSnapshot({
            id: i + 1,
            slotIndex: i,
            roleKey: s.roleKey,
            factionId: `f${i}`,
            alive: true,
            x: 120 + i * 90,
            y: 220,
            hp: Math.max(1, meta.hp - Math.min(20, Math.floor(tick / 10))),
            maxHp: meta.hp,
            shield: s.roleKey === 'shield' ? 6 : 0,
            telemetry: makeTelemetry(s.roleKey, tick),
          });
        }),
      });

    return {
      dispatch(cmd) {
        dispatched.push(cmd);
        if (cmd.type === COMMAND_TYPES.CONFIGURE) {
          w = cmd.width;
          h = cmd.height;
          currentSeats = cmd.seats.map((s) => ({ ...s }));
          tick = 0;
          mode = 'ready';
          events = [];
        } else if (cmd.type === COMMAND_TYPES.START) {
          mode = 'running';
          events.push(createEvent(EVENT_TYPES.ROUND_START, { tick, ballCount: currentSeats.length }));
        } else if (cmd.type === COMMAND_TYPES.PAUSE) {
          if (mode === 'running') mode = 'paused';
        } else if (cmd.type === COMMAND_TYPES.RESUME) {
          if (mode === 'paused') mode = 'running';
        } else if (cmd.type === COMMAND_TYPES.RESET) {
          tick = 0;
          mode = 'ready';
          events = [];
        }
      },
      step(n = 1) {
        for (let i = 0; i < n; i++) {
          tick += 1;
          if (tick === 2) {
            events.push(
              createEvent(EVENT_TYPES.WALL_BOUNCE, {
                tick,
                ballId: 1,
                roleKey: currentSeats[0].roleKey,
                stacks: 1,
                hitBarrier: false,
                x: 30,
                y: 220,
                normalX: 1,
                normalY: 0,
              }),
            );
          }
        }
        return { snapshot: makeSnap(), events: this.drainEvents() };
      },
      snapshot: makeSnap,
      drainEvents() {
        const out = events;
        events = [];
        return out;
      },
    };
  };

  return { createEngine, dispatched };
}

test('mountApp 完整端到端流程：惰性肖像、HUD、选角、尺寸对齐、快捷键与规则弹窗', async () => {
  const root = createMockRoot();
  const { createEngine, dispatched } = createMockEngineFactory();
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  const prevMatchMedia = globalThis.matchMedia;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.matchMedia = () => ({ matches: false });

  let scenarioEngineCalls = 0;
  const listScenarios = (roleKey) => [
    { id: `${roleKey}:0`, roleKey, index: 0, label: '阶段一', tip: `${roleKey} 提示一`, durationSec: 1.5 },
    { id: `${roleKey}:1`, roleKey, index: 1, label: '阶段二', tip: `${roleKey} 提示二`, durationSec: 1.5 },
  ];
  const createScenarioEngine = (scenarioId, opts) => {
    scenarioEngineCalls += 1;
    const roleKey = scenarioId.split(':')[0];
    return createEngine({
      width: opts.width,
      height: opts.height,
      seats: [{ roleKey }, { roleKey: 'vampire' }],
    });
  };

  const app = mountApp({
    root,
    createEngine,
    listScenarios,
    createScenarioEngine,
  });

  try {
    // 1. 初始渲染：2 球对称 HUD，惰性肖像尚未生成
    assert.equal(app.getSnapshot().mode, 'ready');
    assert.equal(root._getCreatedPortraitCanvases(), 0, 'portraits must NOT render eagerly at startup');
    assert.equal(root.getElementById('hud').className, '');
    assert.equal(root.getElementById('hud').children[1].className, 'fighter right');
    assert.match(root.getElementById('play').textContent, /开始对战/);

    // 2. #rules 只列场上角色并采用 WCAG AA uiText，背景点击可关闭
    root.getElementById('help').onclick();
    const roleListHtml = root.getElementById('role-list').innerHTML;
    const listed = ROLE_CATALOG.filter((meta) => roleListHtml.includes(meta.description)).map((meta) => meta.key);
    assert.deepEqual(listed, ['sword', 'vampire']);
    for (const key of listed) assert.ok(roleListHtml.includes(ROLE_PALETTE[key].uiText), `#role-list missing AA uiText for ${key}`);
    assert.equal(root.getElementById('rules').open, true);
    root.getElementById('rules').dispatchEvent({ type: 'click', target: root.getElementById('rules') });
    assert.equal(root.getElementById('rules').open, false);

    // 3. 空格键行为：按钮聚焦时不劫持；中性焦点时切换开战/暂停
    const playBtn = root.getElementById('play');
    root.activeElement = playBtn;
    const hijacked = root.dispatchKeyDown({ code: 'Space', target: playBtn, repeat: false });
    assert.equal(hijacked, false, 'Space must NOT hijack when focus is on a button');
    assert.equal(app.getSnapshot().mode, 'ready');

    root.activeElement = null;
    const handled = root.dispatchKeyDown({ code: 'Space', target: root.body, repeat: false });
    assert.equal(handled, true);
    assert.equal(app.getSnapshot().mode, 'running');
    assert.match(root.getElementById('hud-announcer')?.textContent ?? '', /对战开始/);

    // 推进固定步并检查倍速与音效/全屏安全
    app.tickFrame(16);
    app.tickFrame(48);
    assert.ok(app.getSnapshot().tick > 0);

    const rate = root.getElementById('rate');
    assert.deepEqual([rate.min, rate.max, rate.value], ['0.5', '5', '1']);
    rate.value = '3.7';
    rate.oninput();
    assert.equal(app.controller.rate, 3.7);
    assert.equal(root.getElementById('rate-value').textContent, '3.7×');
    app.controller.setRate(99);
    assert.equal(app.controller.rate, 5, '超出范围时收敛到上限');
    app.controller.setRate(1);

    // 全屏拒绝安全无未捕获异常
    root.getElementById('full').onclick();
    assert.equal(root._wasFullscreenRequested(), true);

    // 设置里的全屏开关跟随真实状态：被拒绝时还原，进入与退出时同步
    const fullToggle = root.getElementById('full-toggle');
    fullToggle.checked = true;
    await fullToggle.onchange();
    assert.equal(fullToggle.checked, false);
    root.fullscreenElement = root.documentElement;
    root.dispatchFullscreenChange();
    assert.equal(fullToggle.checked, true);
    root.fullscreenElement = null;
    root.dispatchFullscreenChange();
    assert.equal(fullToggle.checked, false);

    // 音效开关更新 aria-pressed 与波形路径
    root.getElementById('sound').onclick();
    assert.equal(root.getElementById('sound').getAttribute('aria-pressed'), 'false');
    assert.equal(root.getElementById('wave').getAttribute('d'), 'M16 10l5 5m0-5-5 5');

    // 4. 打开 #options：惰性生成全部 27 角色肖像 + 启动独立预览引擎
    root.getElementById('settings').onclick();
    assert.equal(root.getElementById('options').open, true);
    assert.equal(root._getCreatedPortraitCanvases(), 54, 'lazy portraits rendered on #options open');
    assert.ok(scenarioEngineCalls >= 1);
    assert.match(root.getElementById('detail').innerHTML, /阶段一/);
    assert.equal(root.getElementById('demo-tip').textContent, 'sword 提示一');

    // 对话框打开时主对局暂停步进，预览独立推进
    const mainTickBefore = app.getSnapshot().tick;
    app.tickFrame(80);
    app.tickFrame(120);
    assert.equal(app.getSnapshot().tick, mainTickBefore, 'main arena must pause while dialog is open');
    assert.ok(app.getPreviewSnapshot().tick > 0, 'preview engine must advance independently');

    // 切换预览阶段与角色
    const stageBtns = root._getStageButtons();
    assert.equal(stageBtns.length, 2);
    stageBtns[1].onclick();
    assert.equal(root.getElementById('demo-tip').textContent, 'sword 提示二');

    // 5. 比例预设严格对齐 ARENA_SIZE_STEP = 10
    root.getElementById('wide').value = '950';
    root.getElementById('tall').value = '630';
    root.getElementById('wide').oninput();
    root._ratioButtons.ratio15.onclick();
    const snappedW = Number(root.getElementById('wide').value);
    const snappedH = Number(root.getElementById('tall').value);
    assert.equal(snappedW % ARENA_SIZE_STEP, 0, `width ${snappedW} must snap to step 10`);
    assert.equal(snappedH % ARENA_SIZE_STEP, 0, `height ${snappedH} must snap to step 10`);
    assert.ok(snappedW >= ARENA_SIZE_MIN && snappedW <= ARENA_SIZE_MAX);
    assert.ok(snappedH >= ARENA_SIZE_MIN && snappedH <= ARENA_SIZE_MAX);

    // 6. 添加第 3、第 4 名重复角色并应用开战，验证 3–8 球统一左对齐 squad HUD
    const clickCards = (roleKey) =>
      root.getElementById('cards').onclick({
        target: { closest: () => ({ dataset: { role: roleKey } }) },
      });
    const clickSeats = (dataset) =>
      root.getElementById('seats').onclick({
        target: { closest: () => ({ dataset }) },
      });

    clickCards('sword');
    clickSeats({ add: '' });
    clickCards('shield');
    clickSeats({ add: '' });
    assert.equal(root.getElementById('seat-count').textContent, '4 / 8 人');

    root.getElementById('apply').onclick();
    assert.equal(root.getElementById('options').open, false);
    assert.equal(app.getSnapshot().balls.length, 4);
    assert.equal(root.getElementById('hud').className, 'squad size-4');
    const roster = root.getElementById('hud').children.filter((el) => el.dataset.role);
    assert.equal(roster.length, 4);
    assert.ok(roster.every((el) => el.className === 'fighter'), 'squad HUD must use unified left alignment');
    assert.ok(dispatched.some((c) => c.type === COMMAND_TYPES.CONFIGURE && c.seats.length === 4));

    // 重置按钮触发 reset + start
    root.getElementById('reset').onclick();
    assert.equal(app.getSnapshot().mode, 'running');
    assert.equal(app.getSnapshot().tick, 0);
  } finally {
    app.destroy();
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
    globalThis.matchMedia = prevMatchMedia;
  }
});

test('开始页：盖住主对局，菜单可进入选角、随机乱斗，并能从主菜单继续对战', () => {
  const root = createMockRoot({ withTitle: true });
  const { createEngine, dispatched } = createMockEngineFactory();
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  const byId = (id) => root.getElementById(id);
  const app = mountApp({ root, createEngine, listScenarios: () => [], createScenarioEngine: () => createEngine() });

  try {
    assert.equal(byId('title').open, true, '启动即显示开始页');
    assert.equal(byId('title-continue').hidden, true, '尚无对局时不提供继续');

    root.dispatchKeyDown({ code: 'Space', target: root.body, repeat: false });
    assert.equal(app.getSnapshot().mode, 'ready', '开始页打开时空格不得开战');
    app.tickFrame(16);
    app.tickFrame(48);
    assert.ok(app.controller.title.time > 0, '背景与插画随帧推进');

    byId('title-start').onclick();
    assert.equal(byId('options').open, true);
    byId('options').close();
    assert.equal(byId('title').open, true, '从选角返回仍是开始页');

    byId('title-random').onclick();
    assert.equal(byId('title').open, false);
    assert.equal(app.getSnapshot().mode, 'running');
    const seats = dispatched.find((c) => c.type === COMMAND_TYPES.CONFIGURE).seats.map((s) => s.roleKey);
    assert.ok(seats.length >= 2 && seats.length <= 8, '随机乱斗人数在 2～8 之间');
    assert.equal(new Set(seats).size, seats.length, '角色互不重复');

    app.tickFrame(80);
    app.tickFrame(120);
    root.dispatchKeyDown({ key: 'Escape', target: root.body, repeat: false });
    assert.equal(byId('match-menu').open, true, 'Esc 打开对战菜单');
    const { tick } = app.getSnapshot();
    app.tickFrame(160);
    app.tickFrame(200);
    assert.equal(app.getSnapshot().tick, tick, '菜单打开时对局暂停');
    byId('menu-title').onclick();
    assert.equal(byId('match-menu').open, false);
    assert.equal(byId('title').open, true);
    assert.equal(byId('title-continue').hidden, false);
    byId('title-continue').onclick();
    app.tickFrame(240);
    app.tickFrame(280);
    assert.ok(app.getSnapshot().tick > tick, '继续后对局恢复推进');

    const roster = () => app.getSnapshot().balls.map((ball) => ball.roleKey);
    const before = roster();
    assert.equal(byId('rematch').hidden, false, '随机乱斗中提供再来一局');
    byId('reset').onclick();
    assert.deepEqual(roster(), before, '重新开始保留原来的角色');
    const configures = () => dispatched.filter((c) => c.type === COMMAND_TYPES.CONFIGURE).length;
    const count = configures();
    byId('rematch').onclick();
    assert.equal(configures(), count + 1, '再来一局重新抽人');
    assert.equal(app.getSnapshot().mode, 'running');

    app.controller.picker.open(app.getSnapshot());
    byId('apply').onclick();
    assert.equal(byId('rematch').hidden, true, '自选阵容没有再来一局按钮');
  } finally {
    app.destroy();
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
  }
});

test('车轮战：设好队伍与人数后开打，每队一张血量卡，换人时更新，胜方显示队名', () => {
  const root = createMockRoot({ withTitle: true });
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  const byId = (id) => root.getElementById(id);
  const drag = (id, value) => {
    byId(id).value = String(value);
    byId(id).oninput();
  };
  const app = mountApp({
    root, seed: 5, createEngine: (options) => new MatchEngine(options), listScenarios: () => [], createScenarioEngine: () => null,
  });

  try {
    byId('title-relay').onclick();
    assert.equal(byId('relay').open, true);
    drag('relay-teams', 3);
    drag('relay-size', 2);
    byId('relay-start').onclick();
    assert.equal(byId('relay').open, false);
    assert.equal(byId('title').open, false);
    const { balls, reserves } = app.getSnapshot();
    assert.deepEqual(balls.map((ball) => ball.factionId), ['red', 'blue', 'green']);
    assert.equal(reserves.length, 3);
    const teams = () => byId('hud').children.map((card) => card.children[0].textContent);
    assert.deepEqual(teams(), ['红队 · 候补 1', '蓝队 · 候补 1', '绿队 · 候补 1']);

    const mates = () => byId('hud').children.map((card) => [...card.children[1].innerHTML.matchAll(/class="mate (\w+)"/g)].map(([, state]) => state));
    assert.deepEqual(mates(), Array(3).fill(['fighting', 'waiting']), '候补也列在血量卡上');

    const { engine } = app.controller;
    let now = 16;
    while (app.getSnapshot().mode === 'running' && app.getSnapshot().reserves.length === 3 && now < 400000) {
      engine.step(60);
      app.tickFrame(now += 16);
    }
    assert.equal(byId('hud').children.length, 3, '换人后仍是每队一张卡');
    assert.ok(mates().some((states) => states.join() === 'out,fighting'), '倒下的仍然列出');
    assert.ok(teams().includes('红队 · 候补 0') || teams().includes('蓝队 · 候补 0') || teams().includes('绿队 · 候补 0'));
    while (app.getSnapshot().mode === 'running' && now < 800000) {
      engine.step(60);
      app.tickFrame(now += 16);
    }
    assert.match(byId('hud-announcer').textContent, /对战结束，(红|蓝|绿)队获胜/);

    byId('play').onclick();
    assert.equal(app.getSnapshot().reserves.length, 3, '再来一局沿用队伍数与人数重新抽人');
  } finally {
    app.destroy();
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
  }
});

test('BOSS 战：设人数随机开战，血条单列；自选职业与对战中换人都留在 BOSS 战', () => {
  const root = createMockRoot({ withTitle: true });
  const byId = (id) => root.getElementById(id);
  const app = mountApp({
    root, seed: 5, createEngine: (options) => new MatchEngine(options), listScenarios: () => [], createScenarioEngine: () => null,
  });
  const bossOf = () => app.getSnapshot().balls.filter((ball) => ball.factionId === 'boss');
  const squad = () => app.getSnapshot().balls.filter((ball) => ball.factionId === 'squad').map((ball) => ball.roleKey);

  try {
    byId('title-boss').onclick();
    assert.equal(byId('boss').open, true);
    byId('boss-size').value = '3';
    byId('boss-size').oninput();
    byId('boss-random').onclick();
    assert.equal(byId('boss').open, false);
    assert.equal(byId('title').open, false);
    assert.equal(squad().length, 3);
    assert.deepEqual(bossOf().map((ball) => [ball.roleKey, ball.maxHp]), [['volcano', 3 * 185]]);
    assert.deepEqual(byId('hud').children.map((card) => card.className), ['fighter boss', 'fighter', 'fighter', 'fighter']);
    app.controller.rules.open(app.getSnapshot());
    assert.match(byId('role-list').innerHTML, /BOSS　火山/);
    byId('rematch').onclick();
    assert.equal(bossOf().length, 1);
    assert.equal(squad().length, 3);

    byId('menu-boss').onclick();
    byId('boss-size').value = '1';
    byId('boss-size').oninput();
    byId('boss-pick').onclick();
    assert.equal(byId('options').open, true);
    byId('apply').onclick();
    assert.equal(squad().length, 1);
    assert.equal(bossOf().length, 1);

    const before = squad();
    byId('settings').onclick();
    byId('apply').onclick();
    assert.deepEqual(squad(), before);
    assert.equal(bossOf().length, 1);

    byId('title-start').onclick();
    byId('apply').onclick();
    assert.equal(bossOf().length, 0, '普通选角不带 BOSS');
    assert.equal(app.getSnapshot().balls.length, 2, '单人 BOSS 战后补足人数');
  } finally {
    app.destroy();
  }
});
