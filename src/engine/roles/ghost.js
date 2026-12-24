import { launchAngle } from '../rules/ballistics.js';
// 幽灵（ghost）引擎插件：虚化穿人与灵火。
// 等价基线 src/skills/expansion/ghost.js：
// - 虚化（720 tick 冷却，被咬合/冻结暂停）：写引擎字段 phaseUntil = tick + 300——移动链
//   自动出界环形回绕 + 清轨迹（trail_reset）+ 碰撞自动跳过，插件只写字段与事件；
//   虚化期间 56 半径内首个目标 6 伤、后续 5 伤（触碰表防重，等价基线 k.hits）。
// - 现形：虚化结束当拍向最近敌人发射 13 点灵火（760 速度，ctx.launchShard kind 'wisp'，
//   管线 fly 按初速度弹射并结算 ghost_wisp 通道伤害）。
// 事件：ghost_phase（虚化开启）/ ghost_wisp（现形发射灵火）。
// 契约 helper：无跨模块导出。
import { nearestEnemy } from '../rules/targeting.js';

const PHASE_COOLDOWN_TICKS = 720;
const PHASE_TICKS = 300;
const PHASE_HIT_RADIUS = 56;
const PHASE_DAMAGE = 6;
const SECONDARY_PHASE_DAMAGE = 5;
const WISP_POWER = 13; // 基线 launch 的 n：既是灵火伤害也是事件 damage
const WISP_SPEED = 760;

export const ghostPlugin = {
  roleKey: 'ghost',
  initRoleState() {
    // hits：虚化期间的触碰表（键为球 id，等价基线 k.hits.clear() 逐期重置）
    return { hits: {}, age: 0, lastAt: -1 };
  },
  onTick(ball, ctx) {
    const tick = ctx.tick;
    const rs = ball.roleState;
    if (ctx.ready(ball, PHASE_COOLDOWN_TICKS)) {
      // 虚化开启（等价基线 k.phase = clock() + 300；当拍即生效，穿人判定立刻可用）
      ball.phaseUntil = tick + PHASE_TICKS;
      rs.hits = {};
      ctx.cast(ball);
      ctx.emit('ghost_phase', {
        ballId: ball.id,
        durationTicks: PHASE_TICKS,
      });
    }
    if (ball.phaseUntil > tick) {
      // 虚化穿人：56 半径内首个目标 6 伤、后续 5 伤（等价基线 dist < 56 严格判定）
      for (const target of ctx.state.balls) {
        if (target === ball || !target.alive || target.hp <= 0) continue;
        if (Math.hypot(target.x - ball.x, target.y - ball.y) >= PHASE_HIT_RADIUS) continue;
        if (rs.hits[target.id]) continue;
        const secondary = Object.keys(rs.hits).length > 0;
        rs.hits[target.id] = true;
        ctx.hit(ball, target, secondary ? SECONDARY_PHASE_DAMAGE : PHASE_DAMAGE, { kind: 'ghost_phase' });
      }
    } else if (ball.phaseUntil > 0) {
      // 现形（等价基线 k.phase = 0 先于目标判定：无敌人时灵火作废）
      ball.phaseUntil = -1;
      const target = nearestEnemy(ball, ctx.state);
      if (!target) return;
      ctx.cast(ball);
      ctx.launchShard(ball, ball, launchAngle(ctx, ball, target, WISP_SPEED), {
        kind: 'wisp',
        n: WISP_POWER,
        speed: WISP_SPEED,
        life: 330,
      });
      ctx.emit('ghost_wisp', {
        ballId: ball.id,
        targetId: target.id,
        damage: WISP_POWER,
      });
    }
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated() {},
  getTelemetry(ball, ctx) {
    return {
      kind: 'ghost',
      phaseTicksRemaining: Math.max(0, ball.phaseUntil - ctx.tick),
      castTicksRemaining: Math.max(0, PHASE_COOLDOWN_TICKS - (ball.roleState.age ?? 0)),
    };
  },
  tickOrder: 240,
};
