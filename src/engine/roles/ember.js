// 焚火（ember）引擎插件：火径铺设、踩火灼烧与焚环闭环。
// 等价基线 src/skills/expansion/ember.js（expansionStep 首相位 → tickOrder 130）：
// 每 12 tick 结算一次——先淘汰过期火径点（flames 集合，600 tick 生命），
// 与尾点间距 >6 时追加当前点（>100 视为传送清空火径）；追加前做线段相交检测，
// 首尾闭环即对闭合多边形内全部敌人结算 15 点焚环伤害（impact→hit 通道）并清空火径；
// 随后对 39 内且不在灼烧锁（132 tick）中的敌人结算 7 点踩火伤害。
// 契约说明：基线 enemies(p) 为全体其他存活球（FFA 语义），无阵营过滤，保持等价；
// 基线 k.loop/k.flash 为纯视觉，不建模。
import { dist } from '../rules/targeting.js';

const EMBER_INTERVAL_TICKS = 12;
const TRAIL_LIFE_TICKS = 600;
const TRAIL_GAP = 6;
const TELEPORT_GAP = 100;
const LOOP_MIN_SEGMENTS = 5;
const LOOP_DAMAGE = 15;
const BURN_DAMAGE = 7;
const BURN_RADIUS = 39;
const BURN_LOCK_TICKS = 132;

/** 存活判断（等价基线 hp 真值检查）。 */
function isAlive(ball) {
  return ball.alive && ball.hp > 0;
}

/** 射线法点在多边形内判定（等价基线 inside(t, points)，逐字移植）。 */
function inside(target, points) {
  let yes = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if (a.y > target.y !== b.y > target.y
      && target.x < ((b.x - a.x) * (target.y - a.y)) / (b.y - a.y) + a.x) {
      yes = !yes;
    }
  }
  return yes;
}

export const emberPlugin = {
  roleKey: 'ember',
  initRoleState() {
    return { hits: {}, lastAt: -1 };
  },
  onTick(ball, ctx) {
    // 每 12 tick 结算一次（等价基线 clock() % 12 门闩）
    if (ctx.tick % EMBER_INTERVAL_TICKS) return;
    const { state } = ctx;
    const tick = ctx.tick;
    const rs = ball.roleState;
    // ① 火径过期：生命 600 tick，点列按追加序淘汰（等价基线 FIFO shift 循环）
    const path = [];
    for (const point of state.entities.flames) {
      if (point.ownerId === ball.id) {
        if (tick - point.born >= TRAIL_LIFE_TICKS) {
          ctx.destroyEntity(point, { silent: true });
        } else {
          path.push(point);
        }
      }
    }
    // ② 追加当前点：与尾点间距 >6 才追加（>100 视为传送，清空火径）
    const last = path.length ? path[path.length - 1] : null;
    const gap = last ? dist(last, ball) : Infinity;
    if (!last || gap > TRAIL_GAP) {
      if (last && gap > TELEPORT_GAP) {
        for (const point of path) ctx.destroyEntity(point, { silent: true });
        path.length = 0;
      }
      // ③ 焚环闭环检测：火径尾段（last→当前位置）与历史线段相交即闭环
      //（需至少 6 个历史点，等价基线 i < path.length - 5 门闩）
      for (let i = 0; i < path.length - LOOP_MIN_SEGMENTS; i++) {
        const b = path[i];
        const c = path[i + 1];
        const u = ball.x - last.x;
        const v = ball.y - last.y;
        const s = c.x - b.x;
        const w = c.y - b.y;
        const det = u * w - v * s;
        if (!det) continue;
        const x = b.x - last.x;
        const y = b.y - last.y;
        const f = (x * w - y * s) / det;
        const g = (x * v - y * u) / det;
        if (f < 0 || f > 1 || g < 0 || g > 1) continue;
        const loop = [{ x: last.x + u * f, y: last.y + v * f },
          ...path.slice(i + 1).map((point) => ({ x: point.x, y: point.y }))];
        let totalDealt = 0;
        const affectedIds = [];
        for (const target of state.balls) {
          if (target === ball || !isAlive(target)) continue;
          if (inside(target, loop)) {
            totalDealt += ctx.hit(ball, target, LOOP_DAMAGE, { kind: 'ember_loop' });
            affectedIds.push(target.id);
          }
        }
        ctx.emit('ember_loop_detonate', {
          ballId: ball.id,
          damage: totalDealt,
          affectedIds,
          polygon: loop,
          x: ball.x,
          y: ball.y,
        });
        rs.lastAt = tick;
        for (const point of path) ctx.destroyEntity(point, { silent: true });
        path.length = 0;
        break;
      }
      const point = ctx.spawnEntity('flames', {
        kind: 'emberTrail',
        ownerId: ball.id,
        x: ball.x,
        y: ball.y,
      }, TRAIL_LIFE_TICKS);
      path.push(point);
    }
    // ④ 踩火灼烧：39 内且灼烧锁已过（等价基线 hits.get(t) > clock 反向门闩）
    for (const target of state.balls) {
      if (target === ball || !isAlive(target)) continue;
      if (rs.hits[target.id] > tick) continue;
      if (path.some((point) => dist(point, target) < BURN_RADIUS)) {
        rs.hits[target.id] = tick + BURN_LOCK_TICKS;
        ctx.hit(ball, target, BURN_DAMAGE, { reportHit: true, kind: 'ember_burn' });
        rs.lastAt = tick;
      }
    }
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball, ctx) {
    ctx.clearOwned('flames', ball.id);
  },
  getTelemetry(ball, ctx) {
    let trailCount = 0;
    for (const point of ctx.state.entities.flames) {
      if (point.ownerId === ball.id) trailCount += 1;
    }
    return { kind: 'ember', trailCount };
  },
  tickOrder: 130,
};
