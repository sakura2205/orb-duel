import { ROLE_BY_KEY, ROLE_CATALOG } from '../../config/catalog.js';
import { nearestEnemies } from '../rules/targeting.js';
import { bash } from './shield.js';

const FIRST_COPY_DELAY = 240;
const COPY_DURATION = 1620;
const SWITCH_COOLDOWN = COPY_DURATION;
const MAX_FORM_DURATION = 2400;
const SWITCH_SHIELD_GAIN = 3;
const SWITCH_SHIELD_MAX = 9;

function extractSkillCooldownTicks(subT) {
  if (!subT || typeof subT !== 'object') return 0;
  if (typeof subT.bombTicks === 'number' && subT.bombTicks > 0) return subT.bombTicks;
  if (typeof subT.castTicksRemaining === 'number') return Math.max(0, subT.castTicksRemaining);
  for (const [k, v] of Object.entries(subT)) {
    if (typeof v === 'number' && Number.isFinite(v) && k.endsWith('TicksRemaining')) {
      return Math.max(0, v);
    }
  }
  return 0;
}

// 依赖全局独立管线相位或复活替身的 4 个角色不纳入直委池，其余 31 个角色均 100% 真实委托执行原技能。
const EXCLUDED_KEYS = new Set(['mimic', 'split', 'vampire', 'charm']);
const COPYABLE_POOL = ROLE_CATALOG
  .map((m) => m.key)
  .filter((key) => !EXCLUDED_KEYS.has(key));

function signal(ctx, ball, action, roleKey, at = ball) {
  ctx.emit('mimic_copy', { ballId: ball.id, action, roleKey, x: at.x, y: at.y });
}

/** 构造轻量包装上下文：一旦被模仿角色真正施法/发射弹体/召唤/造成技能伤害或回复，即标记 hasCastSkill。 */
function createTrackingCtx(ctx, onSkillCast) {
  const tracked = Object.create(ctx);
  for (const method of [
    'cast',
    'emit',
    'spawnEntity',
    'launchShard',
    'applyDamage',
    'applyImpact',
    'applyPiercingDamage',
    'hit',
    'blast',
    'emitBlast',
    'heal',
    'attachSpark',
    'knockback',
  ]) {
    if (typeof ctx[method] === 'function') {
      tracked[method] = (...args) => {
        onSkillCast();
        return ctx[method](...args);
      };
    }
  }
  return tracked;
}

/** 临时以被模仿角色的身份与 subState 运行真实插件钩子，结束后无条件还原。 */
function runDelegated(ball, ctx, fn, trackSkill = true) {
  const rs = ball.roleState;
  const copiedKey = rs?.copiedKey;
  if (!copiedKey || !rs.subState) return undefined;
  const plugin = ctx.state.plugins?.[copiedKey];
  if (!plugin) return undefined;

  const prevState = ball.roleState;
  const prevKey = ball.roleKey;
  const prevShield = ball.shield;
  const delegatedCtx = trackSkill && !rs.hasCastSkill
    ? createTrackingCtx(ctx, () => { rs.hasCastSkill = true; })
    : ctx;

  ball.roleState = rs.subState;
  ball.roleKey = copiedKey;
  try {
    return fn(plugin, delegatedCtx);
  } finally {
    rs.subState = ball.roleState;
    ball.roleState = prevState;
    ball.roleKey = prevKey;
    if (trackSkill && !rs.hasCastSkill) {
      if (ball.shield > prevShield || rs.subState?.lastAt === ctx.tick) {
        rs.hasCastSkill = true;
      }
    }
    if (!ball.alive) {
      rs.copiedKey = null;
      rs.subState = null;
      rs.copyUntil = -1;
      rs.forceSwitchAt = -1;
      rs.hasCastSkill = false;
    }
  }
}

/** 切换形态或阵亡时安全清理上一形态的残留部署物与束缚状态。 */
function teardownForm(ball, ctx) {
  const rs = ball.roleState;
  if (!rs.copiedKey || !rs.subState) return;
  runDelegated(ball, ctx, (plugin, dCtx) => {
    plugin.onEliminated?.(ball, dCtx);
  }, false);
  for (const col of ['portals', 'thorns', 'walls', 'flames', 'honey', 'potions', 'mirrors', 'faults', 'timeMarks', 'wells', 'beams', 'boulders', 'links', 'missiles', 'shards']) {
    ctx.clearOwned(col, ball.id);
  }
  ball.phaseUntil = -1;
  rs.copiedKey = null;
  rs.subState = null;
  rs.copyUntil = -1;
  rs.forceSwitchAt = -1;
  rs.hasCastSkill = false;
}

/** 初始化目标角色的真实 subState，并给予适度预充以便切形后迅速放出招牌技能。 */
function initCopiedSubState(ball, targetKey, ctx) {
  const plugin = ctx.state.plugins?.[targetKey];
  if (!plugin) return {};
  const prevState = ball.roleState;
  const prevKey = ball.roleKey;
  let sub = {};
  ball.roleKey = targetKey;
  try {
    sub = plugin.initRoleState(ball, ctx) ?? ball.roleState ?? {};
  } finally {
    ball.roleState = prevState;
    ball.roleKey = prevKey;
  }
  // 适度预充冷却计数，让观战者在切形后 1~3 秒内立刻看到真实招牌技能释放。
  // 炼金术士投药前 72 tick 会提前生成空中药瓶（300 - 72 = 228），预充到 210 保证首瓶完整起飞。
  if (typeof sub.age === 'number' && sub.age === 0) sub.age = targetKey === 'brew' ? 210 : 240;
  if (typeof sub.charge === 'number' && sub.charge === 0) sub.charge = 320;
  if (typeof sub.flux === 'number' && sub.flux === 0) sub.flux = 520;
  if (typeof sub.orbit === 'number' && sub.orbit === 0) sub.orbit = 720;
  if (typeof sub.wait === 'number' && sub.wait === 0) sub.wait = 480;
  if (typeof sub.timer === 'number' && sub.timer === 0) sub.timer = 420;
  return sub;
}

function switchForm(ctx, ball, newKey, at = ball) {
  const rs = ball.roleState;
  const prevKey = rs.copiedKey;
  const changed = prevKey !== newKey;
  if (prevKey) teardownForm(ball, ctx);

  rs.copiedKey = newKey;
  rs.subState = initCopiedSubState(ball, newKey, ctx);
  rs.copyUntil = ctx.tick + COPY_DURATION;
  rs.switchReadyAt = ctx.tick + SWITCH_COOLDOWN;
  rs.forceSwitchAt = ctx.tick + MAX_FORM_DURATION;
  rs.hasCastSkill = false;
  rs.age = 0;
  if (changed && ball.shield < SWITCH_SHIELD_MAX) {
    ball.shield = Math.min(SWITCH_SHIELD_MAX, ball.shield + SWITCH_SHIELD_GAIN);
  }
  ctx.cast(ball);
  signal(ctx, ball, 'copy', newKey, at);
}

/** 木桩和 BOSS 没有可以借用的角色技能。 */
const isUncopyable = (key) => !ROLE_BY_KEY[key];

function pickRandomForm(ctx, ball, enemies) {
  const rs = ball.roleState;
  const arenaKeys = [...new Set(
    enemies
      .map((e) => e.roleKey)
      .filter((k) => !isUncopyable(k) && !EXCLUDED_KEYS.has(k) && k !== rs.copiedKey),
  )];
  if (arenaKeys.length && ctx.rng.next() < 0.5) {
    return ctx.pickRandom(arenaKeys);
  }
  const pool = COPYABLE_POOL.filter((k) => k !== rs.copiedKey);
  return ctx.pickRandom(pool) ?? 'stitch';
}

/** 模仿剑客时的先手斩击（供碰撞管线在 touchPriority >= 100 阶段调用）。 */
export function mimicFirstStrike(ball, other, ctx) {
  const rs = ball.roleState;
  if (rs.copiedKey !== 'sword' || !other.alive || other.factionId === ball.factionId) return;
  runDelegated(ball, ctx, (plugin, dCtx) => {
    plugin.onBallCollision?.(ball, other, dCtx);
  });
}

export const mimicPlugin = {
  roleKey: 'mimic',
  tickOrder: 54,
  initRoleState: () => ({
    age: 0,
    copiedKey: null,
    copyUntil: -1,
    switchReadyAt: -1,
    forceSwitchAt: -1,
    hasCastSkill: false,
    subState: null,
    glassHits: {},
  }),
  getSpeedMultiplier(ball, other, ctx) {
    const mult = runDelegated(ball, ctx, (plugin, dCtx) => plugin.getSpeedMultiplier?.(ball, other, dCtx), false);
    return typeof mult === 'number' && Number.isFinite(mult) ? mult : 1;
  },
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;
    const enemies = nearestEnemies(ball, state);

    // 开局 2 秒未触敌：随机变身为新的真实角色形态。
    if (!rs.copiedKey) {
      if (ctx.ready(ball, FIRST_COPY_DELAY) && enemies.length) {
        switchForm(ctx, ball, pickRandomForm(ctx, ball, enemies), ball);
      }
      return;
    }

    // 形态满 13.5 秒且至少已释放过一次技能（或达到 20 秒兜底上限）才切换下一形态。
    const reachedForceCap = rs.forceSwitchAt > 0 && tick >= rs.forceSwitchAt;
    if ((tick >= rs.copyUntil && rs.hasCastSkill) || reachedForceCap) {
      switchForm(ctx, ball, pickRandomForm(ctx, ball, enemies), ball);
      return;
    }

    // 真实委托执行目标角色的 onTick！
    runDelegated(ball, ctx, (plugin, dCtx) => {
      plugin.onTick?.(ball, dCtx);
    });
  },
  onWallBounce(ball, info, ctx) {
    const result = runDelegated(ball, ctx, (plugin, dCtx) => plugin.onWallBounce?.(ball, info, dCtx));
    return typeof result === 'number' && Number.isFinite(result) ? result : 0;
  },
  onBallCollision(ball, other, ctx) {
    const rs = ball.roleState;
    const tick = ctx.tick;
    if (!other.alive || other.factionId === ball.factionId) return;

    // 先执行当前模仿形态的真实碰撞技能（剑客已在先手阶段 onFirstStrike 执行，此处跳过防重复斩击）
    if (rs.copiedKey === 'shield' && ball.shield > 0) {
      bash(ctx, ball, other);
      rs.hasCastSkill = true;
    } else if (rs.copiedKey !== 'sword') {
      runDelegated(ball, ctx, (plugin, dCtx) => {
        plugin.onBallCollision?.(ball, other, dCtx);
      });
    }
    if (!ball.alive || !other.alive) return;

    // 接触偷师：未变身时立刻复制；变身期间未到指定时间（13.5 秒）接触无法模仿其他小球，需满时且至少放过一次技能（或达 20 秒上限）才可换形。
    const reachedForceCap = rs.forceSwitchAt > 0 && tick >= rs.forceSwitchAt;
    const canSwitch = !rs.copiedKey || ((tick >= rs.copyUntil && rs.hasCastSkill) || reachedForceCap);
    if (canSwitch && !isUncopyable(other.roleKey) && other.roleKey !== 'mimic') {
      const targetKey = EXCLUDED_KEYS.has(other.roleKey)
        ? pickRandomForm(ctx, ball, nearestEnemies(ball, ctx.state))
        : other.roleKey;
      if (targetKey !== rs.copiedKey) {
        switchForm(ctx, ball, targetKey, other);
      }
    }
  },
  onBeforeDamage(target, hit, ctx) {
    return runDelegated(target, ctx, (plugin, dCtx) => plugin.onBeforeDamage?.(target, hit, dCtx));
  },
  onAfterDamage(target, hit, ctx) {
    runDelegated(target, ctx, (plugin, dCtx) => plugin.onAfterDamage?.(target, hit, dCtx));
  },
  onEliminated(ball, ctx) {
    teardownForm(ball, ctx);
  },
  getTelemetry(ball, ctx) {
    const rs = ball.roleState;
    const remaining = rs.copiedKey ? Math.max(0, rs.copyUntil - ctx.tick) : 0;
    const subT = rs.copiedKey && rs.subState
      ? runDelegated(ball, ctx, (plugin, dCtx) => plugin.getTelemetry?.(ball, dCtx), false)
      : null;
    const skillCd = rs.copiedKey
      ? extractSkillCooldownTicks(subT)
      : Math.max(0, FIRST_COPY_DELAY - rs.age);
    return {
      kind: 'mimic',
      copiedKey: rs.copiedKey,
      copied: subT,
      copyTicksRemaining: remaining,
      castTicksRemaining: skillCd,
    };
  },
};
