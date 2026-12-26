import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { ROLE_CATALOG } from '../../src/config/catalog.js';
import { ROLE_TELEMETRY_FIELDS } from '../../src/protocol/snapshot.js';
import { validateClientRoleVisualPlugin } from '../../src/protocol/role-plugin.js';
import {
  DARK_SURFACES,
  ROLE_PALETTE,
  contrastRatio,
  ensureReadableOnDark,
  getRolePalette,
  getSeatPalettes,
  pickContrastInk,
} from '../../src/client/design/palette.js';
import { withRecolor } from '../../src/client/render/recolor.js';
import {
  DEFAULT_VISUAL_FLAGS,
  createVisualFlags,
} from '../../src/client/design/visual-flags.js';
import {
  ROLE_VISUAL_BY_KEY,
  ROLE_VISUAL_PLUGINS,
  RoleVisualRegistry,
} from '../../src/client/roles/index.js';

test('所有 54 角色视觉插件均已注册且通过 validateClientRoleVisualPlugin 校验', () => {
  assert.equal(ROLE_VISUAL_PLUGINS.length, ROLE_CATALOG.length);
  assert.equal(ROLE_VISUAL_PLUGINS.length, 54);

  for (const meta of ROLE_CATALOG) {
    assert.ok(RoleVisualRegistry.has(meta.key), `missing role plugin: ${meta.key}`);
    const plugin = RoleVisualRegistry.get(meta.key);
    assert.equal(plugin, ROLE_VISUAL_BY_KEY[meta.key]);
    const errors = validateClientRoleVisualPlugin(plugin);
    assert.deepEqual(errors, [], `${meta.key} plugin validation errors: ${errors.join('; ')}`);

    assert.ok(plugin.portrait, `${meta.key} should declare portrait transform`);
    assert.equal(typeof plugin.needsTargetAngle, 'boolean', `${meta.key} needsTargetAngle must be boolean`);
    assert.ok(plugin.audioProfile, `${meta.key} should declare audioProfile`);
    assert.ok(plugin.palette, `${meta.key} should declare palette`);
  }

  // O(1) 朝向角开关：仅 sword / vampire / shield 依赖最近敌人朝向角
  const angleRoles = ROLE_VISUAL_PLUGINS.filter((p) => p.needsTargetAngle).map((p) => p.roleKey);
  assert.deepEqual(angleRoles.sort(), ['shield', 'sword', 'vampire']);

  // 吸血鬼咬住时置顶绘制
  const vampire = RoleVisualRegistry.get('vampire');
  assert.equal(typeof vampire.topPassWhen, 'function');
  assert.equal(vampire.topPassWhen({ telemetry: { biting: true }, status: {} }), true);
  assert.equal(vampire.topPassWhen({ telemetry: { biting: false }, status: { grappleTargetId: 2 } }), true);
  assert.equal(vampire.topPassWhen({ telemetry: { biting: false }, status: { grappleTargetId: null } }), false);
});

test('palette.js 为全部 27 角色提供 WCAG AA >= 4.5 可读文字色并准确标记低对比球体描边', () => {
  const darkModalSurfaces = [...new Set([...DARK_SURFACES, '#111215', '#16171c', '#18191f'])];

  for (const meta of ROLE_CATALOG) {
    const p = getRolePalette(meta.key);
    assert.ok(p, `missing palette for ${meta.key}`);
    assert.equal(p, ROLE_PALETTE[meta.key]);
    assert.ok(Object.isFrozen(p));

    for (const bg of darkModalSurfaces) {
      const ratio = contrastRatio(p.uiText, bg);
      assert.ok(
        ratio >= 4.5,
        `${meta.key} uiText (${p.uiText}) contrast on ${bg} is ${ratio.toFixed(2)} (< 4.5)`,
      );
    }

    assert.ok(p.hpInk === '#111216' || p.hpInk === '#ffffff');
  }

  // 明亮球体使用深色数字，深色球体使用白色数字
  assert.equal(pickContrastInk('#ffffff'), '#111216');
  assert.equal(pickContrastInk('#ffe435'), '#111216');
  assert.equal(pickContrastInk('#35f6e4'), '#111216');
  assert.equal(pickContrastInk('#111215'), '#ffffff');
  assert.equal(pickContrastInk('#04050b'), '#ffffff');

  // 必须标记全部 6 个低对比/半透明球体进行 HP 深色描边
  for (const key of ['shield', 'vampire', 'ghost', 'charm', 'frost', 'brew']) {
    assert.equal(getRolePalette(key).needsHpStroke, true, `${key} should require HP stroke`);
  }

  // ensureReadableOnDark 能够提亮极暗颜色以满足 AA 4.5
  const lifted = ensureReadableOnDark('#1c2f7a', darkModalSurfaces, 4.5);
  for (const bg of darkModalSurfaces) {
    assert.ok(contrastRatio(lifted, bg) >= 4.5);
  }
});

test('visual-flags.js 全部 6 项实验视觉钩子默认严格为 false 且冻结', () => {
  const expectedKeys = [
    'hitFlash',
    'shieldBreakBeam',
    'mirrorAfterimage',
    'invulnerableSparks',
    'puppetTensionShake',
    'duplicateSeatBadge',
  ];
  assert.deepEqual(Object.keys(DEFAULT_VISUAL_FLAGS).sort(), expectedKeys.sort());
  assert.ok(Object.isFrozen(DEFAULT_VISUAL_FLAGS));
  for (const key of expectedKeys) {
    assert.strictEqual(DEFAULT_VISUAL_FLAGS[key], false, `DEFAULT_VISUAL_FLAGS.${key} must be false`);
  }

  const custom = createVisualFlags({ hitFlash: true, unknownFlag: true });
  assert.ok(Object.isFrozen(custom));
  assert.strictEqual(custom.hitFlash, true);
  assert.strictEqual(custom.shieldBreakBeam, false);
  assert.strictEqual('unknownFlag' in custom, false);
});

test('全部 27 角色 formatTelemetry 与 formatDemoBadge 正确处理正常值与边界状态', () => {
  const sampleTelemetry = {
    sword: [
      { kind: 'sword', stacks: 0, attack: 1, tier: 0 },
      { kind: 'sword', stacks: 15, attack: 64, tier: 3 },
    ],
    vampire: [
      { kind: 'vampire', biting: false, targetSeconds: 0, bonusSeconds: 2, reserve: 4 },
      { kind: 'vampire', biting: true, targetSeconds: 2.3, bonusSeconds: 0, reserve: 0 },
    ],
    portal: [{ kind: 'portal', gateCount: 3, nextGateSeconds: 2 }],
    shield: [{ kind: 'shield', shield: 10, bashDamage: 16 }],
    garden: [
      { kind: 'garden', plantCount: 4, sowTicksRemaining: 240, paused: false },
      { kind: 'garden', plantCount: 6, sowTicksRemaining: 0, paused: true },
    ],
    frost: [
      { kind: 'frost', lanceTicksRemaining: 300, chargingSlow: false },
      { kind: 'frost', lanceTicksRemaining: 120, chargingSlow: true },
    ],
    lightning: [{ kind: 'lightning', strikeTicksRemaining: 480 }],
    charm: [
      { kind: 'charm', castTicksRemaining: 600, paused: false },
      { kind: 'charm', castTicksRemaining: 600, paused: true },
    ],
    gravity: [
      { kind: 'gravity', wellTicksRemaining: 540, chargingSlow: false },
      { kind: 'gravity', wellTicksRemaining: 540, chargingSlow: true },
    ],
    wind: [
      { kind: 'wind', wakeTicksRemaining: 300 },
      { kind: 'wind', wakeTicksRemaining: 0 },
    ],
    rock: [
      { kind: 'rock', dropTicksRemaining: 480, faultActive: false },
      { kind: 'rock', dropTicksRemaining: 240, faultActive: true },
    ],
    magnet: [
      { kind: 'magnet', bladeTicksRemaining: 300, discReturning: null, bladeReady: false },
      { kind: 'magnet', bladeTicksRemaining: 0, discReturning: null, bladeReady: true },
      { kind: 'magnet', bladeTicksRemaining: 0, discReturning: false, bladeReady: false },
      { kind: 'magnet', bladeTicksRemaining: 0, discReturning: true, bladeReady: false },
    ],
    time: [
      { kind: 'time', markTicksRemaining: null, rewindTicksRemaining: 600, paused: false, pendingHeal: 0 },
      { kind: 'time', markTicksRemaining: null, rewindTicksRemaining: 600, paused: true, pendingHeal: 0 },
      { kind: 'time', markTicksRemaining: 180, rewindTicksRemaining: 0, paused: false, pendingHeal: 12 },
    ],
    ember: [{ kind: 'ember', trailCount: 18 }],
    hive: [{ kind: 'hive', beeCount: 3, hatchTicksRemaining: 240 }],
    mirror: [
      { kind: 'mirror', mirrorActive: false, castTicksRemaining: 360 },
      { kind: 'mirror', mirrorActive: true, castTicksRemaining: 120 },
    ],
    dice: [
      { kind: 'dice', face: null, rollTicksRemaining: 480, shield: 0 },
      { kind: 'dice', face: 6, rollTicksRemaining: 360, shield: 15 },
    ],
    plague: [{ kind: 'plague', infectedCount: 2, spreadTicksRemaining: 480 }],
    tide: [
      { kind: 'tide', flow: 1, waveCount: 1, surfTicks: 0 },
      { kind: 'tide', flow: -1, waveCount: 1, surfTicks: 0 },
    ],
    puppet: [{ kind: 'puppet', castTicksRemaining: 480 }],
    split: [{ kind: 'split', orbCount: 2, fissionTicksRemaining: 240 }],
    rage: [
      { kind: 'rage', bloodthirsting: false, dashTicksRemaining: 240, undyingTicksRemaining: 0 },
      { kind: 'rage', bloodthirsting: true, dashTicksRemaining: 120, undyingTicksRemaining: 0 },
      { kind: 'rage', bloodthirsting: true, dashTicksRemaining: 120, undyingTicksRemaining: 240 },
    ],
    brew: [
      { kind: 'brew', reagentIndex: 0, throwTicksRemaining: 180 },
      { kind: 'brew', reagentIndex: 1, throwTicksRemaining: 180 },
      { kind: 'brew', reagentIndex: 2, throwTicksRemaining: 180 },
    ],
    builder: [
      { kind: 'builder', wallCount: 2, siegeCollapsing: false, buildTicksRemaining: 360 },
      { kind: 'builder', wallCount: 4, siegeCollapsing: true, buildTicksRemaining: 0 },
    ],
    hunter: [{ kind: 'hunter', diveTicks: 0, castTicksRemaining: 500 }, { kind: 'hunter', diveTicks: 20, castTicksRemaining: 600 }],
    amber: [{ kind: 'amber', crystals: 2, stored: 1, castTicksRemaining: 220 }, { kind: 'amber', crystals: 0, stored: 0, castTicksRemaining: 0 }],
    stitch: [{ kind: 'stitch', pins: 2, threads: 1, castTicksRemaining: 180 }, { kind: 'stitch', pins: 0, threads: 0, castTicksRemaining: 0 }],
    gladiator: [
      { kind: 'gladiator', stanceTicks: 0, spinning: false, castTicksRemaining: 420 },
      { kind: 'gladiator', stanceTicks: 180, spinning: false, castTicksRemaining: 0 },
      { kind: 'gladiator', stanceTicks: 0, spinning: true, castTicksRemaining: 0 },
    ],
    parasite: [{ kind: 'parasite', hosts: 1, larvae: 1, maxGrowthPct: 65 }, { kind: 'parasite', hosts: 0, larvae: 0, maxGrowthPct: 0 }],
    origami: [
      { kind: 'origami', folds: 1, warningTicks: 0, castTicksRemaining: 480 },
      { kind: 'origami', folds: 2, warningTicks: 90, castTicksRemaining: 0 },
    ],
    bomber: [
      { kind: 'bomber', bombTicks: 0, carrierId: null, castTicksRemaining: 360 },
      { kind: 'bomber', bombTicks: 180, carrierId: 2, castTicksRemaining: 0 },
    ],
    chest: [
      { kind: 'chest', chests: 2, enraged: 0, castTicksRemaining: 300 },
      { kind: 'chest', chests: 3, enraged: 1, castTicksRemaining: 0 },
    ],
    bubble: [
      { kind: 'bubble', bubbles: 2, giants: 0, castTicksRemaining: 240 },
      { kind: 'bubble', bubbles: 3, giants: 1, castTicksRemaining: 0 },
    ],
    mimic: [
      { kind: 'mimic', copiedKey: null, copied: null, copyTicksRemaining: 0, castTicksRemaining: 360 },
      { kind: 'mimic', copiedKey: 'sword', copied: { kind: 'sword', stacks: 3, attack: 13, tier: 0 }, copyTicksRemaining: 420, castTicksRemaining: 120 },
    ],
    referee: [
      { kind: 'referee', rule: null, ruleTicksRemaining: 0, yellowCount: 0, castTicksRemaining: 180 },
      { kind: 'referee', rule: 'no_wall', ruleTicksRemaining: 480, yellowCount: 1, castTicksRemaining: 480 },
    ],
    angler: [
      { kind: 'angler', hookActive: false, hookTicks: 0, castTicksRemaining: 240 },
      { kind: 'angler', hookActive: true, hookTicks: 360, castTicksRemaining: 360 },
    ],
    shade: [
      { kind: 'shade', stretchedCount: 0, backstabs: 0, castTicksRemaining: 0 },
      { kind: 'shade', stretchedCount: 1, backstabs: 3, castTicksRemaining: 0 },
    ],
    lux: [
      { kind: 'lux', warningTicks: 0, bounces: 4, castTicksRemaining: 360 },
      { kind: 'lux', warningTicks: 30, bounces: 4, castTicksRemaining: 30 },
    ],
    tetro: [
      { kind: 'tetro', pieces: 0, castTicksRemaining: 240 },
      { kind: 'tetro', pieces: 3, castTicksRemaining: 300 },
    ],
    sweeper: [
      { kind: 'sweeper', minesLeft: 0, boardTicks: 0, castTicksRemaining: 120 },
      { kind: 'sweeper', minesLeft: 18, boardTicks: 600, castTicksRemaining: 0 },
    ],
    firework: [
      { kind: 'firework', rockets: 0, duds: 0, castTicksRemaining: 240 },
      { kind: 'firework', rockets: 2, duds: 1, castTicksRemaining: 200 },
    ],
    snake: [
      { kind: 'snake', length: 0, beans: 0 },
      { kind: 'snake', length: 18, beans: 14 },
    ],
    cue: [
      { kind: 'cue', shots: 0, castTicksRemaining: 450 },
      { kind: 'cue', shots: 18, castTicksRemaining: 0 },
    ],
    paint: [
      { kind: 'paint', fillPercent: 0, castTicksRemaining: 240 },
      { kind: 'paint', fillPercent: 100, castTicksRemaining: 0 },
    ],
    chef: [
      { kind: 'chef', ingredients: 0, cooking: false },
      { kind: 'chef', ingredients: 3, cooking: true },
    ],
    drum: [
      { kind: 'drum', combo: 0, castTicksRemaining: 168 },
      { kind: 'drum', combo: 5, castTicksRemaining: 0 },
    ],
    snow: [
      { kind: 'snow', size: 0, piles: 0 },
      { kind: 'snow', size: 10, piles: 14 },
    ],
    weather: [
      { kind: 'weather', weather: 'calm', level: 0, castTicksRemaining: 180 },
      { kind: 'weather', weather: 'rainbow', level: 5, castTicksRemaining: 0 },
    ],
    train: [
      { kind: 'train', cars: 3, castTicksRemaining: 150 },
      { kind: 'train', cars: 10, castTicksRemaining: 0 },
    ],
    cat: [
      { kind: 'cat', mood: 'stroll' },
      { kind: 'cat', mood: 'frenzy' },
    ],
    doll: [
      { kind: 'doll', layers: 4, castTicksRemaining: 150 },
      { kind: 'doll', layers: 1, castTicksRemaining: 0 },
    ],
    frog: [
      { kind: 'frog', chain: 0, airTicks: 0, castTicksRemaining: 120 },
      { kind: 'frog', chain: 4, airTicks: 60, castTicksRemaining: 240 },
    ],
    spider: [
      { kind: 'spider', threads: 0, nets: 0 },
      { kind: 'spider', threads: 9, nets: 2 },
    ],
    ghost: [
      { kind: 'ghost', phaseTicksRemaining: 0, castTicksRemaining: 480 },
      { kind: 'ghost', phaseTicksRemaining: 180, castTicksRemaining: 0 },
    ],
  };

  assert.deepEqual(Object.keys(sampleTelemetry).sort(), Object.keys(ROLE_TELEMETRY_FIELDS).sort());

  for (const [roleKey, payloads] of Object.entries(sampleTelemetry)) {
    for (const payload of [...payloads, { kind: roleKey }, {}]) {
      const text = RoleVisualRegistry.formatTelemetry(roleKey, payload);
      assert.equal(typeof text, 'string', `${roleKey} formatTelemetry must return string`);
      assert.ok(text.length > 0, `${roleKey} formatTelemetry should be non-empty`);
      assert.doesNotMatch(text, /undefined|NaN/, `${roleKey} telemetry leaked undefined/NaN: ${text}`);

      const badge = RoleVisualRegistry.formatDemoBadge(roleKey, payload);
      assert.equal(typeof badge, 'string', `${roleKey} formatDemoBadge must return string`);
      assert.doesNotMatch(badge, /undefined|NaN/, `${roleKey} badge leaked undefined/NaN: ${badge}`);
    }
  }
});

test('分层设计系统样式表遵守视觉红线（无 transition: all / Arial / font-weight: 1000）', () => {
  const files = ['tokens.css', 'base.css', 'arena.css', 'picker.css', 'rules.css', 'settings.css', 'title.css'];
  let combined = '';
  for (const file of files) {
    const css = readFileSync(resolve('styles', file), 'utf8');
    assert.ok(css.length > 100, `styles/${file} should not be empty`);
    assert.doesNotMatch(css, /transition\s*:\s*all\b/i, `${file} must not use transition: all`);
    assert.doesNotMatch(css, /\bArial\b/, `${file} must not use bare Arial`);
    assert.doesNotMatch(css, /font-weight\s*:\s*1000\b/, `${file} must not use synthetic font-weight: 1000`);
    combined += '\n' + css;
  }
  assert.match(combined, /tabular-nums/);
  assert.match(combined, /:focus-visible/);
  assert.match(combined, /prefers-reduced-motion:\s*reduce/);
  assert.match(combined, /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)/);
  assert.doesNotMatch(combined, /calc\(\s*76vw\s*\+\s*350px\s*\)/);
});

test('重复角色换色：首个席位保持原色，其余席位两两不同且文字清晰', () => {
  for (const { key } of ROLE_CATALOG) {
    const palettes = getSeatPalettes(Array(8).fill(key));
    assert.equal(palettes[0], ROLE_PALETTE[key]);
    assert.equal(new Set(palettes.map((p) => p.bodyFill)).size, 8, `${key} 球体颜色重复`);
    for (const p of palettes.slice(1)) {
      for (const surface of DARK_SURFACES) assert.ok(contrastRatio(p.uiText, surface) >= 4.5, key);
      assert.equal(p.recolor(p.bodyFill), p.bodyFill, '已换过的颜色不再变化');
    }
  }
  const [first, , other] = getSeatPalettes(['sword', 'vampire', 'sword']);
  assert.equal(first.recolor, undefined);
  assert.match(other.recolor('#ffdb3980'), /^#[0-9a-f]{6}80$/, '保留透明度');
  assert.equal(other.recolor('rgba(1,2,3,.5)'), 'rgba(1,2,3,.5)');
});

test('withRecolor 只在绘制期间替换颜色，结束或出错后恢复', () => {
  class Context {
    #fill = '';
    get fillStyle() { return this.#fill; }
    set fillStyle(value) { this.#fill = value; }
  }
  const ctx = new Context();
  assert.throws(() => withRecolor(ctx, () => 'blue', () => {
    ctx.fillStyle = 'red';
    throw new Error('stop');
  }), /stop/);
  assert.equal(ctx.fillStyle, 'blue');
  ctx.fillStyle = 'red';
  assert.equal(ctx.fillStyle, 'red');
});
