// 炼金术士（brew）引擎插件：投药、药池与混色。
// 等价基线 src/skills/expansion/brew.js：
// - 调制（300 tick 循环，被咬合/冻结暂停）：向出手时预判的位置溅射 55 半径 3 伤（brew_splash
//   通道）；场上无同色药池时在落点留下 1500 tick 药池，否则两瓶混合：
//   红蓝爆燃（145 半径 10 伤）/ 红金萃取（161 内 6 伤并以实际伤害回血）/ 蓝金冰封
//  （133 半径 7 伤 + 161 内敌人定身 132 tick，引擎字段 stasisUntil——纯定身不冻结）。
// - 吸附半径 min(300, max(205, 场地对角×0.18))：优先吸附最近的同色药池。
// - 空中药瓶（missiles 集合 kind: 'bottle'）：结算前 72 tick 开始逼近落点，由本插件在
//   tick 相位推进（管线 fly 只推进 shards，不触碰 missiles）；投掷时销毁。
// 实体：entities.missiles（kind: 'bottle'，纯展示投影）+ entities.potions（地面药池）。
// 事件：brew_throw（投药）/ brew_mix（混色，mixKind ∈ detonate|extract|freeze）。
// 契约 helper：无跨模块导出（药瓶/药池全部在本插件 tick 相位内自持）。
import { landingPoint } from '../rules/ballistics.js';
import { nearestEnemy, enemiesOf } from '../rules/targeting.js';

const BREW_CYCLE_TICKS = 300;
const BREW_FLIGHT_TICKS = 72;
const SPLASH_RADIUS = 55;
const SPLASH_DAMAGE = 3;
const POOL_LIFE_TICKS = 1500;
const ATTRACT_MAX_RANGE = 300;
const ATTRACT_MIN_RANGE = 205;
const ATTRACT_DIAGONAL_RATIO = 0.18;
const DETONATE_RADIUS = 145;
const DETONATE_DAMAGE = 10;
const FREEZE_RADIUS = 133;
const FREEZE_DAMAGE = 7;
const STASIS_RADIUS = 161;
const STASIS_TICKS = 132;
const EXTRACT_RING_RADIUS = 133;
const EXTRACT_RADIUS = 161;
const EXTRACT_DAMAGE = 6;

/**
 * 吸附最近的同色活跃药池（等价基线 attract）：
 * 大场地按对角线略微放宽距离；遍历按插入序，距离相等时取后者（d <= limit 原样保留）。
 */
export function attract(ctx, ball, type, target) {
  const { state } = ctx;
  const range = Math.min(
    ATTRACT_MAX_RANGE,
    Math.max(ATTRACT_MIN_RANGE, Math.hypot(state.width, state.height) * ATTRACT_DIAGONAL_RATIO),
  );
  let best = null;
  let limit = range;
  for (const pool of state.entities.potions) {
    if (pool.ownerId !== ball.id) continue;
    if (pool.type === type || pool.untilTick <= ctx.tick) continue;
    const d = Math.hypot(pool.x - target.x, pool.y - target.y);
    if (d <= limit) {
      best = pool;
      limit = d;
    }
  }
  return best;
}

/** 取出并销毁空中药瓶，返回其记录（无瓶时 null，等价基线 k.bottle = null）。 */
function takeBottle(ctx, rs) {
  if (rs.bottleEid == null) return null;
  const bottle = rs.bottleEid != null
    ? (ctx.state.entities.missiles.find((m) => m.eid === rs.bottleEid) ?? null)
    : null;
  rs.bottleEid = null;
  if (bottle) {
    ctx.destroyEntity(bottle, { silent: true });
    return bottle;
  }
  return null;
}

/** 推进空中药瓶（等价基线 advanceBottle：出手时确定落点，目标转向不会影响落点）。 */
function advanceBottle(ctx, ball, rs) {
  const remaining = BREW_CYCLE_TICKS - rs.age;
  if (remaining > BREW_FLIGHT_TICKS || ball.grappledById != null || ball.frozenTicks > 0) return;
  let bottle = rs.bottleEid != null
    ? (ctx.state.entities.missiles.find((m) => m.eid === rs.bottleEid) ?? null)
    : null;
  if (!bottle) {
    const target = nearestEnemy(ball, ctx.state);
    if (!target) return;
    const point = landingPoint(ctx, target, remaining / 120);
    bottle = ctx.spawnEntity('missiles', {
      kind: 'bottle',
      ownerId: ball.id,
      x: ball.x,
      y: ball.y,
      // 即将投出的药剂序号（等价基线 f.type = k.phase % 3）
      type: rs.phase % 3,
      side: ball.y < 96 ? 1 : -1,
      progress: 0,
      reagentEid: null,
      targetX: point.x, targetY: point.y,
    }, BREW_FLIGHT_TICKS);
    rs.bottleEid = bottle.eid;
  }
  bottle.x += (bottle.targetX - bottle.x) / (remaining + 1);
  bottle.y += (bottle.targetY - bottle.y) / (remaining + 1);
  bottle.progress = 1 - remaining / BREW_FLIGHT_TICKS;
  const reagent = attract(ctx, ball, bottle.type, { x: bottle.targetX, y: bottle.targetY });
  bottle.reagentEid = reagent ? reagent.eid : null;
}

/** 药池过期清理（等价基线 k.units.filter(end > clock())，只清自己的）。 */
function expirePools(ctx, ball, tick) {
  for (const pool of [...ctx.state.entities.potions]) {
    if (pool.ownerId === ball.id && pool.untilTick <= tick) {
      ctx.destroyEntity(pool, { silent: true });
    }
  }
}

export const brewPlugin = {
  roleKey: 'brew',
  initRoleState() {
    // phase：药剂序号计数器（% 3 得 0=红 1=蓝 2=金）；bottleEid：空中药瓶实体
    return { phase: 0, age: 0, lastAt: -1, bottleEid: null };
  },
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const tick = ctx.tick;
    if (ctx.ready(ball, BREW_CYCLE_TICKS)) {
      // 瓶落地：先销毁空中药瓶（等价基线 ready 分支首行 k.bottle = null）
      const bottle = takeBottle(ctx, rs);
      const bottleEid = bottle?.eid ?? 0;
      const target = bottle ? { x: bottle.targetX, y: bottle.targetY } : nearestEnemy(ball, ctx.state);
      // 等价基线：无目标直接返回（本轮药池过期检查也被跳过）
      if (!target) return;
      const type = rs.phase % 3;
      rs.phase += 1;
      const prev = attract(ctx, ball, type, target);
      const splashX = target.x;
      const splashY = target.y;
      ctx.cast(ball);
      ctx.emit('brew_throw', {
        mixed: Boolean(prev),
        ballId: ball.id,
        eid: bottleEid,
        reagentIndex: type,
        x: splashX,
        y: splashY,
      });
      // 溅射（等价基线 blast(p, t, 55, 4)，无论是否混色都结算）
      ctx.blast(ball, target, SPLASH_RADIUS, SPLASH_DAMAGE, {
        kind: 'brew_splash', variant: ['red', 'blue', 'gold'][type],
      });
      if (!prev) {
        // 无同色药池：落点留池（等价基线 k.units.push）
        ctx.spawnEntity('potions', {
          kind: 'potion',
          ownerId: ball.id,
          x: splashX,
          y: splashY,
          type,
          untilTick: tick + POOL_LIFE_TICKS,
        }, POOL_LIFE_TICKS);
      } else {
        // 混色：消耗被吸附药池（mix 位运算等价基线 (1 << prev.type) | (1 << type)）
        ctx.destroyEntity(prev, { silent: true });
        const mix = (1 << prev.type) | (1 << type);
        ctx.emit('brew_mix', {
          ballId: ball.id,
          aEid: prev.eid,
          bEid: bottleEid,
          mixKind: mix === 6 ? 'freeze' : mix === 5 ? 'extract' : 'detonate',
          x: splashX,
          y: splashY,
        });
        if (mix === 6) {
          // 蓝金「冰封」：133 半径 7 伤 + 161 内敌人定身 132 tick
          ctx.blast(ball, target, FREEZE_RADIUS, FREEZE_DAMAGE, { kind: 'brew_mix', variant: 'blue_gold_freeze' });
          for (const enemy of enemiesOf(ball, ctx.state)) {
            if (Math.hypot(splashX - enemy.x, splashY - enemy.y) < STASIS_RADIUS) {
              enemy.stasisUntil = tick + STASIS_TICKS;
            }
          }
        } else if (mix === 5) {
          ctx.emitBlast(ball, target, EXTRACT_RING_RADIUS, 'red_gold_extract', 0);
          // 红金「萃取」：161 内 6 伤，实际伤害回血（等价基线 restore(p, hit(p, b, 6))）
          for (const enemy of enemiesOf(ball, ctx.state)) {
            if (Math.hypot(splashX - enemy.x, splashY - enemy.y) < EXTRACT_RADIUS) {
              ctx.heal(ball, ctx.hit(ball, enemy, EXTRACT_DAMAGE, { kind: 'brew_mix' }), 'brew_mix');
            }
          }
        } else {
          // 红蓝「爆燃」：145 半径 10 伤
          ctx.blast(ball, target, DETONATE_RADIUS, DETONATE_DAMAGE, {
            kind: 'brew_mix', variant: 'red_blue_explode',
          });
        }
      }
    } else {
      advanceBottle(ctx, ball, rs);
    }
    expirePools(ctx, ball, tick);
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball, ctx) {
    takeBottle(ctx, ball.roleState);
    ctx.clearOwned('potions', ball.id);
  },
  getTelemetry(ball, ctx) {
    const rs = ball.roleState;
    return {
      kind: 'brew',
      reagentIndex: rs.phase % 3,
      throwTicksRemaining: Math.max(0, BREW_CYCLE_TICKS - (rs.age ?? 0)),
    };
  },
  tickOrder: 220,
};
