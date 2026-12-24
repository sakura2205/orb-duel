// 演示场景域（阶段 2.1 引擎内核）——冻结契约（前端依赖，签名不得改动）：
// - listScenarios(roleKey)：该角色全部场景 [{ id, roleKey, index, label, tip, durationSec }]
// - getScenario(scenarioId)：按 id（`<roleKey>:<index>`）取场景定义
// - buildScenarioPlan(scenarioId, seed)：引擎 loadScenario 消费的执行计划
// - createScenarioEngine 由 MatchEngine 静态方法承载（见 MatchEngine.createScenarioEngine）。
// 场景引擎口径：PREVIEW_ARENA 600×220、预置站位/冷却/实体、ScriptedRng（脚本耗尽后
// 回退确定性 PRNG）、mode 直接 running（跳过 ready）；引擎内无 preview 标记。
import { slashDamage } from '../roles/sword.js';
import { ROLE_CATALOG, TRAINING_DUMMY } from '../../config/catalog.js';
import { SCENARIOS, SCENARIO_ARENA } from './presets.js';

// 木桩仅参与通用物理与受击结算，没有任何技能钩子。
export const dummyPlugin = Object.freeze({
  roleKey: TRAINING_DUMMY.key,
  initRoleState: () => ({}),
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated() {},
  getTelemetry: () => ({ kind: TRAINING_DUMMY.key }),
});

// 场景在指定 tick 施加外部条件，反伤、换位、回溯等仍走正式对战逻辑。
export function applyCue(ctx, cue) {
  const [actor, dummy] = ctx.state.balls;
  if (cue.type === 'portal') {
    ctx.spawnEntity('portals', {
      kind: 'portal', ownerId: dummy.id, x: dummy.x, y: dummy.y, inside: true, charged: false,
    });
  } else if (cue.type === 'hold') {
    dummy.grappleTargetId = actor.id;
    actor.grappledById = dummy.id;
    // 回溯前只模拟束缚，不产生吸血伤害。
    Object.assign(dummy.roleState, { drainTicksLeft: 110, drainTickCount: 0 });
  } else if (cue.type === 'damage') {
    const source = ctx.state.balls[cue.source ?? 1];
    const target = ctx.state.balls[cue.target ?? 0];
    const amount = cue.slash ? slashDamage(source, target, cue.amount, ctx.tick) : cue.amount;
    ctx.applyDamage(target, amount, { source, kind: 'training', reportHit: true });
  } else if (cue.type === 'heal') {
    const target = ctx.state.balls[cue.target ?? 1];
    if (target?.alive) ctx.heal(target, cue.amount ?? 10, 'training');
  } else if (cue.type === 'shield') {
    const target = ctx.state.balls[cue.target ?? 1];
    if (target?.alive) target.shield = Math.min(16, target.shield + (cue.amount ?? 6));
  }
}

/** 场景定义（presets.js 的转录条目）。 */
function assertKnownRole(roleKey) {
  if (!ROLE_CATALOG.some((meta) => meta.key === roleKey)) {
    throw new TypeError(`listScenarios: unknown roleKey "${roleKey}"`);
  }
}

/** 该角色的全部演示场景（按 index 升序；契约返回字段白名单）。 */
export function listScenarios(roleKey) {
  assertKnownRole(roleKey);
  return SCENARIOS
    .filter((scenario) => scenario.roleKey === roleKey)
    .map((scenario) => ({
      id: scenario.id,
      roleKey: scenario.roleKey,
      index: scenario.index,
      label: scenario.label,
      tip: scenario.tip,
      durationSec: scenario.durationSec,
    }));
}

/** 按 id 取场景定义；不存在抛 TypeError（契约行为）。 */
export function getScenario(scenarioId) {
  const scenario = SCENARIOS.find((entry) => entry.id === scenarioId);
  if (!scenario) {
    throw new TypeError(`getScenario: unknown scenarioId "${scenarioId}"`);
  }
  return scenario;
}

/**
 * 声明式 setup 翻译（presets.js 的纯数据 → 引擎操作）。
 * - balls[i] 下标对应座位序；字段可选：x/y/vx/vy 摆位（等价基线 setupDemo 预摆 +
 *   at() 覆盖）、hpDelta 相对扣血、shield/chill/charmerId/charmUntil/surfUntil 直设、
 *   roleState 合并注入角色冷却计数。
 * - entities 注入预置场地实体（spawnEntity 自动补 eid/born/life/ownerSlotIndex）。
 */
export function applySetup(ctx, spec) {
  const { state } = ctx;
  if (spec?.cues) state.cues = structuredClone(spec.cues);
  state.balls.forEach((ball, index) => {
    const ballSpec = spec?.balls?.[index] ?? {};
    ball.x = ballSpec.x ?? [112, 435][index] ?? ball.x;
    ball.y = ballSpec.y ?? 110;
    ball.vx = ballSpec.vx ?? [58, -48][index] ?? 0;
    ball.vy = ballSpec.vy ?? 0;
    if (ballSpec.reserve != null) ball.reserve = ballSpec.reserve;
    if (ballSpec.phaseUntil != null) ball.phaseUntil = ballSpec.phaseUntil;
    if (ballSpec.hp != null) ball.hp = ballSpec.hp;
    if (ballSpec.hpDelta != null) ball.hp = Math.max(1, ball.hp + ballSpec.hpDelta);
    if (ballSpec.shield != null) ball.shield = ballSpec.shield;
    if (ballSpec.chill != null) ball.chill = ballSpec.chill;
    if (ballSpec.charmerId != null) ball.charmerId = ballSpec.charmerId;
    if (ballSpec.charmUntil != null) ball.charmUntil = ballSpec.charmUntil;
    if (ballSpec.surfUntil != null) ball.surfUntil = ballSpec.surfUntil;
    // 嵌套列表会在战斗中被消费，重播时不能与预设或其他引擎共享。
    if (ballSpec.roleState) Object.assign(ball.roleState, structuredClone(ballSpec.roleState));
  });
  for (const [collection, list] of Object.entries(spec?.entities ?? {})) {
    for (const fields of list ?? []) {
      ctx.spawnEntity(collection, { kind: collection.slice(0, -1), ...structuredClone(fields) });
    }
  }
}

/**
 * 构建引擎 loadScenario 执行计划：
 * - width/height：预览场地 600×220
 * - seats：主角 + 对手（opponents 按 roleKey 展开，FFA 各自独立阵营）
 * - rngScript：ScriptedRng 脚本序列（影响断言的关键 roll；其余走 fallback PRNG）
 * - setup(ctx)：预置站位/冷却/实体（声明式数据经 applySetup 翻译，等价基线 demo setup）
 * - initialTick：需要历史 tick 的场景（如布门的 300 / 时序清除的 210）
 */
export function buildScenarioPlan(scenarioId, seed) {
  const scenario = getScenario(scenarioId);
  const seats = [
    { roleKey: scenario.roleKey },
    ...scenario.opponents.map((roleKey) => ({ roleKey })),
  ];
  return {
    width: SCENARIO_ARENA.width,
    height: SCENARIO_ARENA.height,
    seats,
    seed,
    rngScript: scenario.rngScript ?? [],
    setup: (ctx) => applySetup(ctx, scenario.setup),
    initialTick: scenario.initialTick ?? 0,
  };
}
