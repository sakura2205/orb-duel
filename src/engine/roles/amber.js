import { DT } from '../../config/constants.js';
import { bounceInArena, keepInside } from '../rules/arena.js';
import { launchAngle } from '../rules/ballistics.js';
import { dist, nearestEnemies } from '../rules/targeting.js';
import { advanceBees, BEE_SPEED } from './hive.js';
import { advanceDisc } from './magnet.js';

const PERIOD = 600;
const LIMIT = 3;
const HOLD = 144;
const SPACING = 36;
const CRYSTAL_DAMAGE = 8;
const CRYSTAL_MARGIN = 24;
const DRIFT_SPEED = 110;
/** 每 tick 随机偏转的最大弧度，让结晶慢悠悠地拐弯。 */
const DRIFT_WANDER = 0.08;

function signal(ctx, ball, action, at) {
  ctx.emit('amber_crystal', { ballId: ball.id, action, x: at.x, y: at.y });
}

function grow(ctx, ball, target) {
  const rs = ball.roleState;
  // 在来袭路线前方生长，给收藏家留出绕回结晶的距离。
  const angle = Math.atan2(target.y - ball.y, target.x - ball.x);
  const radius = Math.max(82, Math.min(165, dist(ball, target) * 0.55));
  let crystal;
  for (let i = 0; i < 12; i++) {
    const a = angle + i * Math.PI / 6;
    crystal = {
      x: Math.max(CRYSTAL_MARGIN, Math.min(ctx.state.width - CRYSTAL_MARGIN, ball.x + radius * Math.cos(a))),
      y: Math.max(CRYSTAL_MARGIN, Math.min(ctx.state.height - CRYSTAL_MARGIN, ball.y + radius * Math.sin(a))),
      born: ctx.tick, item: null, victimId: null,
    };
    keepInside(ctx.state.edges, crystal, CRYSTAL_MARGIN);
    if (dist(ball, crystal) > 62 && rs.crystals.every((c) => dist(c, crystal) > 55)) break;
  }
  const heading = ctx.rng.next() * Math.PI * 2;
  Object.assign(crystal, { vx: DRIFT_SPEED * Math.cos(heading), vy: DRIFT_SPEED * Math.sin(heading) });
  rs.crystals.push(crystal);
  signal(ctx, ball, 'grow', crystal);
  if (rs.crystals.length === LIMIT) {
    rs.nextBurst = ctx.tick + SPACING;
    signal(ctx, ball, 'resonate', ball);
  }
}

/** 结晶不追任何人：朝随机方向飘，边飘边拐弯，碰到场边弹回。 */
function drift(ctx, c) {
  const turn = (ctx.rng.next() - 0.5) * 2 * DRIFT_WANDER;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  [c.vx, c.vy] = [c.vx * cos - c.vy * sin, c.vx * sin + c.vy * cos];
  c.x += c.vx * DT;
  c.y += c.vy * DT;
  bounceInArena(c, CRYSTAL_MARGIN, ctx.state);
}

function collect(ctx, ball, c) {
  for (const list of [ctx.state.entities.shards, ctx.state.entities.missiles]) {
    for (const shot of list) {
      const source = ctx.ballById(shot.ownerId);
      if (!source?.alive || source.factionId === ball.factionId || dist(c, shot) > 32) continue;
      c.item = { kind: shot.kind, n: shot.n ?? 0, type: shot.type ?? 0 };
      if (shot.kind === 'bottle' && source.roleState.bottleEid === shot.eid) {
        // 药瓶的落地计时归炼金术士所有，截获后消耗本轮投药。
        source.roleState.bottleEid = null;
        source.roleState.age = 0;
        source.roleState.phase++;
      }
      ctx.destroyEntity(shot, { silent: true });
      signal(ctx, ball, 'store', c);
      return true;
    }
  }
  return false;
}

function release(ctx, ball, c, target) {
  const item = c.item ?? { kind: 'amber', n: CRYSTAL_DAMAGE };
  const from = { x: c.x, y: c.y, ownerId: ball.id, kind: item.kind };
  if (item.kind === 'bee') {
    const angle = launchAngle(ctx, c, target, BEE_SPEED);
    ctx.spawnEntity('missiles', { ...from, vx: BEE_SPEED * Math.cos(angle),
      vy: BEE_SPEED * Math.sin(angle), honey: false, endTick: ctx.tick + 780 }, 780);
  } else if (item.kind === 'disc') {
    // 收藏家释放的磁刃保留原速。
    const outboundSpeed = 9;
    ctx.spawnEntity('missiles', { ...from, outboundSpeed, returnSpeed: 10, targetId: target.id, back: false, glideTicks: 0,
      angle: launchAngle(ctx, c, target, outboundSpeed * 120, 0.05), hitIds: {}, tail: [] });
  } else {
    const angle = launchAngle(ctx, c, target, 720);
    const shot = ctx.launchShard(ball, c, angle, {
      kind: item.kind === 'lance' ? 'stored_ice' : item.kind,
      n: item.n, speed: 720, life: 300,
    });
    shot.released = true;
    shot.type = item.type ?? 0;
  }
}

function shatter(ctx, ball, c, enemies) {
  const rs = ball.roleState;
  rs.crystals.splice(rs.crystals.indexOf(c), 1);
  const at = c.victimId != null ? ctx.ballById(c.victimId) ?? c : c;
  rs.bursts.push({ x: at.x, y: at.y, tick: ctx.tick });
  signal(ctx, ball, 'break', at);
  if (c.victimId != null) {
    const victim = ctx.ballById(c.victimId);
    if (victim?.alive) ctx.hit(ball, victim, CRYSTAL_DAMAGE, { kind: 'amber_shatter' });
  } else if (enemies.length) {
    const target = enemies.filter((t) => t.alive).sort((a, b) => dist(a, c) - dist(b, c))[0];
    if (target) release(ctx, ball, c, target);
  }
}

export const amberPlugin = {
  roleKey: 'amber',
  tickOrder: 38,
  initRoleState: () => ({ age: 0, crystals: [], bursts: [], nextBurst: null, glassHits: {} }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    while (rs.bursts.length && ctx.tick - rs.bursts[0].tick >= 54) rs.bursts.shift();
    const enemies = nearestEnemies(ball, ctx.state);
    if (ctx.ready(ball, PERIOD) && enemies.length && rs.crystals.length < LIMIT) {
      grow(ctx, ball, enemies[0]);
    }
    for (const c of [...rs.crystals]) {
      if (!ball.alive) return;
      if (c.victimId != null) {
        const target = ctx.ballById(c.victimId);
        if (ctx.tick >= c.until || !target?.alive) shatter(ctx, ball, c, enemies);
        continue;
      }
      if (rs.nextBurst != null && ctx.tick >= rs.nextBurst) {
        shatter(ctx, ball, c, enemies);
        rs.nextBurst += SPACING;
        continue;
      }
      if (rs.nextBurst == null) drift(ctx, c);
      if (!c.item) collect(ctx, ball, c);
      if (!c.item) {
        const victim = enemies.find((t) => t.alive && t.phaseUntil <= ctx.tick
          && t.stasisUntil <= ctx.tick && dist(t, c) <= 48);
        if (victim) {
          c.victimId = victim.id;
          c.until = ctx.tick + HOLD;
          victim.stasisUntil = c.until;
          signal(ctx, ball, 'seal', victim);
          continue;
        }
      }
      if (rs.nextBurst == null && dist(c, ball) <= 45 && (c.item || ctx.tick - c.born > 72)) {
        shatter(ctx, ball, c, enemies);
      }
    }
    if (!rs.crystals.length) rs.nextBurst = null;
    if (!ball.alive) return;
    advanceBees(ball, ctx);
    for (const disc of ctx.state.entities.missiles.filter((m) => m.ownerId === ball.id && m.kind === 'disc')) {
      if (ball.alive) advanceDisc(ball, ctx, disc);
    }
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball, ctx) {
    for (const c of ball.roleState.crystals) {
      const victim = c.victimId != null && ctx.ballById(c.victimId);
      if (victim && victim.stasisUntil === c.until) victim.stasisUntil = -1;
    }
    ball.roleState.crystals = [];
    ctx.clearOwned('missiles', ball.id);
    ctx.clearOwned('honey', ball.id);
  },
  getTelemetry(ball) {
    const rs = ball.roleState;
    return { kind: 'amber', crystals: rs.crystals.length, stored: rs.crystals.filter((c) => c.item).length,
      castTicksRemaining: Math.max(0, PERIOD - rs.age) };
  },
};
