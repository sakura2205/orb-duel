import { bounceInside } from '../rules/arena.js';
import { launchAngle } from '../rules/ballistics.js';
// 裂变（split）引擎插件：射胞、阈值裂变与子球接替。
// 等价基线 src/skills/expansion/split.js + defense.js 的 v20 接替分支：
// ① 每 444 tick 对最近的其他存活球（含友军，等价基线 nearest）发射飞胞——本体 7 伤（至少 3 名存活敌人时双发）、
//   每枚子球 3 伤（kind 'cell'，速 820、寿 350 tick，经引擎 shards 管线推进）；
// ② 裂变为每 tick 检测（等价基线 split() 内联判断，非受击触发）：hp > 4 且
//   hp ≤ maxHp × [0.75, 0.4][phase] 时本体直接扣除 2 × min(9, floor(hp/4))（不经伤害
//   管线），沿速度方向 ±0.62 弧度生成两枚子球（subOrbs 实体，速度为每秒标度，
//   位移按基线 bounceAt 的 /120 除法推进）；
// ③ 子球自管理：720 tick 生命，自然到期融回本体（回复剩余 hp 并发 split_merge）；
//   末 70 tick 归巢（朝本体 min(900, 距离×10) 速）；半径 15 场地弹跳；触任意其他存活球
//   （含友军）43 像素内反弹、自损 1 hp、锁 48 tick，并对目标结算 5 伤（kind split_orb）；
// ④ 本体濒死时子球接替（onEliminated）：弹出最后一枚子球改写本体 x/y/hp/vx/vy 并清空
//   轨迹，本体在钩子返回后因 hp > 0 免于真死，并发 split_succeed。
import { nearestEnemies } from '../rules/targeting.js';
import { BASE_SPEED } from '../../config/constants.js';

const SPLIT_SHOOT_COOLDOWN_TICKS = 444;
const CELL_DAMAGE_PRIMARY = 7;
const CELL_DAMAGE_SECONDARY = 3;
const CELL_SPEED = 820;
const CELL_LIFE_TICKS = 350;
const FISSION_RATIOS = [0.75, 0.4];
const FISSION_HP_FLOOR = 4;
const FISSION_ANGLE_OFFSET = 0.62;
const SUB_ORB_HP_CAP = 9;
const SUB_ORB_LIFE_TICKS = 720;
const SUB_ORB_HOMING_WINDOW_TICKS = 70;
const SUB_ORB_HOMING_SPEED_CAP = 900;
const SUB_ORB_RADIUS = 15;
const SUB_ORB_TRIGGER_RANGE = 43;
const SUB_ORB_CONTACT_DAMAGE = 5;
const SUB_ORB_HP_LOSS_PER_HIT = 1;
const SUB_ORB_LOCK_TICKS = 48;

/** 本体的全部存活子球记录（按生成序，等价基线 k.units）。 */
function ownedSubOrbs(ctx, ball) {
  return ctx.state.entities.subOrbs.filter((record) => record.ownerId === ball.id);
}

/** 最近的其他存活球（含友军，距离并列时保持数组序，等价基线 nearest）。 */
function nearestOther(ball, state) {
  return state.balls
    .filter((other) => other !== ball && other.alive && other.hp > 0)
    .sort((x, y) => Math.hypot(x.x - ball.x, x.y - ball.y) - Math.hypot(y.x - ball.x, y.y - ball.y))[0]
    ?? null;
}

export const splitPlugin = {
  roleKey: 'split',
  initRoleState() {
    // phase 为裂变阈值档位下标（0 → 0.75，1 → 0.4，≥2 不再裂变，等价基线 k.phase）
    return { age: 0, lastAt: -1, phase: 0 };
  },
  onTick(ball, ctx) {
    const { state } = ctx;
    const tick = state.tick;
    const rs = ball.roleState;
    // ① 射胞（冷却被咬合/冻结时暂停；无目标时冷却照常消耗，等价基线）
    if (ctx.ready(ball, SPLIT_SHOOT_COOLDOWN_TICKS)) {
      const target = nearestOther(ball, state);
      if (target) {
        const units = [ball, ...ownedSubOrbs(ctx, ball)];
        if (nearestEnemies(ball, state).length >= 3) units.push(ball);
        ctx.cast(ball);
        ctx.emit('split_shoot', {
          ballId: ball.id,
          x: ball.x,
          y: ball.y,
          missileCount: units.length,
        });
        for (const [i, u] of units.entries()) {
          const twin = u === ball && units.length > 1 && units.at(-1) === ball;
          const offset = twin ? (i === 0 ? -0.09 : 0.09) : 0;
          ctx.launchShard(ball, u, launchAngle(ctx, u, target, CELL_SPEED) + offset, {
            kind: 'cell',
            n: u === ball ? CELL_DAMAGE_PRIMARY : CELL_DAMAGE_SECONDARY,
            speed: CELL_SPEED,
            life: CELL_LIFE_TICKS,
          });
        }
      }
    }
    // ② 裂变（每 tick 阈值检测；阈值档耗尽时比较值为 undefined，条件恒假，等价基线）
    const ratio = FISSION_RATIOS[rs.phase];
    if (ratio != null && ball.hp > FISSION_HP_FLOOR && ball.hp <= ball.maxHp * ratio) {
      rs.phase += 1;
      const childHp = Math.min(SUB_ORB_HP_CAP, Math.floor(ball.hp / 4));
      // 本体直接扣血（不经伤害管线，无事件、无传导、不可能致死，等价基线）
      ball.hp -= 2 * childHp;
      const childIds = [];
      for (const sign of [-1, 1]) {
        const angle = Math.atan2(ball.vy, ball.vx) + sign * FISSION_ANGLE_OFFSET;
        const record = ctx.spawnEntity('subOrbs', {
          ownerId: ball.id,
          x: ball.x,
          y: ball.y,
          // 速度为每秒标度（等价基线 320 × cos/sin），位移按 bounceAt 的 /120 推进
          vx: BASE_SPEED * Math.cos(angle),
          vy: BASE_SPEED * Math.sin(angle),
          hp: childHp,
          bornTick: tick,
          lifeTicks: SUB_ORB_LIFE_TICKS,
          lockUntil: 0,
          progress: 0,
        }, SUB_ORB_LIFE_TICKS);
        childIds.push(record.eid);
      }
      ctx.cast(ball);
      ctx.emit('split_divide', {
        ballId: ball.id,
        thresholdRatio: ratio,
        childIds,
      });
    }
    // ③ 子球推进（倒序遍历，等价基线 k.units 逆序循环）
    const units = ownedSubOrbs(ctx, ball);
    for (let i = units.length - 1; i >= 0; i--) {
      const u = units[i];
      const remaining = u.bornTick + u.lifeTicks - tick;
      // 自然到期：融回本体（回复剩余 hp）并发 split_merge，随后移除
      if (remaining <= 0) {
        const healed = ctx.heal(ball, u.hp, 'split_merge');
        ctx.emit('split_merge', { ballId: ball.id, healedAmount: healed });
        ctx.destroyEntity(u, { silent: true });
        continue;
      }
      // 末 70 tick 归巢：朝本体重定向，速度 min(900, 距离×10)（每秒标度，等价基线）
      if (remaining < SUB_ORB_HOMING_WINDOW_TICKS) {
        const angle = Math.atan2(ball.y - u.y, ball.x - u.x);
        const speed = Math.min(SUB_ORB_HOMING_SPEED_CAP, Math.hypot(u.x - ball.x, u.y - ball.y) * 10);
        u.vx = Math.cos(angle) * speed;
        u.vy = Math.sin(angle) * speed;
      }
      // 场地弹跳（半径 15，等价基线 bounceAt：先 x 轴后 y 轴，位移为 /120 除法）
      u.x += u.vx / 120;
      if (u.x < SUB_ORB_RADIUS || u.x > state.width - SUB_ORB_RADIUS) {
        u.x = Math.min(state.width - SUB_ORB_RADIUS, Math.max(SUB_ORB_RADIUS, u.x));
        u.vx *= -1;
      }
      u.y += u.vy / 120;
      if (u.y < SUB_ORB_RADIUS || u.y > state.height - SUB_ORB_RADIUS) {
        u.y = Math.min(state.height - SUB_ORB_RADIUS, Math.max(SUB_ORB_RADIUS, u.y));
        u.vy *= -1;
      }
      bounceInside(state.edges, u, SUB_ORB_RADIUS);
      u.progress = Math.min(1, (tick - u.bornTick) / (u.lifeTicks || 1));
      if (u.lockUntil > tick) continue;
      // 触球反弹：任意其他存活球（含友军，等价基线 enemies 遍历），命中即结算并跳出
      for (const t of state.balls) {
        if (t === ball || !t.alive || t.hp <= 0) continue;
        if (Math.hypot(u.x - t.x, u.y - t.y) < SUB_ORB_TRIGGER_RANGE) {
          const angle = Math.atan2(u.y - t.y, u.x - t.x);
          u.vx = Math.cos(angle) * BASE_SPEED;
          u.vy = Math.sin(angle) * BASE_SPEED;
          u.hp -= SUB_ORB_HP_LOSS_PER_HIT;
          u.lockUntil = tick + SUB_ORB_LOCK_TICKS;
          if (u.hp <= 0) ctx.destroyEntity(u, { silent: true });
          // 5 伤以本体为源（impact 通道）；子球阵亡不影响本次结算（等价基线顺序）
          ctx.hit(ball, t, SUB_ORB_CONTACT_DAMAGE, { kind: 'split_orb' });
          break;
        }
      }
    }
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  // 子球接替（等价基线 lose() 的 v20 分支）：弹出最后一枚子球改写本体，hp > 0 即免死
  onEliminated(ball, ctx) {
    const units = ownedSubOrbs(ctx, ball);
    if (!units.length) return;
    const child = units[units.length - 1];
    ball.x = child.x;
    ball.y = child.y;
    ball.hp = child.hp;
    ball.vx = child.vx;
    ball.vy = child.vy;
    ball.trail = [];
    ctx.destroyEntity(child, { silent: true });
    ctx.emit('trail_reset', { ballId: ball.id, reason: 'split_succeed' });
    ctx.emit('split_succeed', {
      predecessorId: ball.id,
      successorId: ball.id,
    });
  },
  getTelemetry(ball, ctx) {
    return {
      kind: 'split',
      orbCount: ownedSubOrbs(ctx, ball).length,
      fissionTicksRemaining: Math.max(0, SPLIT_SHOOT_COOLDOWN_TICKS - (ball.roleState.age ?? 0)),
    };
  },
  tickOrder: 200,
};
