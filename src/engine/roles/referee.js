import { BALL_RADIUS } from '../../config/constants.js';
import { nearestEnemies } from '../rules/targeting.js';

const PERIOD = 840;
const RULE_TICKS = 1200;
const FIRST_WHISTLE_DELAY = 180;
const RULES = ['no_wall', 'no_cast', 'no_touch'];
const FOUL_COOLDOWN = 48;
const YELLOW_DAMAGE = 3;
const RED_DAMAGE = 12;
const RED_STASIS_TICKS = 180;
const FLASH_TICKS = 72;

function signal(ctx, ball, action, rule, at = ball) {
  ctx.emit('referee_whistle', {
    ballId: ball.id,
    action,
    rule: rule ?? 'none',
    x: at.x,
    y: at.y,
  });
}

function pickNextRule(ctx, lastRule) {
  const pool = RULES.filter((r) => r !== lastRule);
  return ctx.pickRandom(pool) ?? 'no_wall';
}

/** 正与该球接触的存活球。碰撞管线只在席位靠前的一方记录 touchIds，需双向查。 */
function touchingIds(ball, balls) {
  return balls
    .filter((other) => other !== ball && other.alive && (ball.touchIds[other.id] || other.touchIds[ball.id]))
    .map((other) => other.id);
}

export const refereePlugin = {
  roleKey: 'referee',
  tickOrder: 55,
  initRoleState: () => ({
    age: PERIOD - FIRST_WHISTLE_DELAY,
    rule: null,
    lastRule: null,
    ruleUntil: -1,
    cards: {},
    flashes: [],
  }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;
    const { width, height } = state;

    while (rs.flashes.length && tick >= rs.flashes[0].untilTick) {
      rs.flashes.shift();
    }

    const enemies = nearestEnemies(ball, state);

    // 禁令结束后才开始冷却。
    if (!rs.rule && ctx.ready(ball, PERIOD) && enemies.length) {
      rs.rule = pickNextRule(ctx, rs.lastRule);
      rs.lastRule = rs.rule;
      rs.ruleUntil = tick + RULE_TICKS;
      ctx.cast(ball);
      signal(ctx, ball, 'decree', rs.rule, ball);
    }
    if (tick >= rs.ruleUntil) rs.rule = null;

    // 禁令间歇也持续记录敌人状态，避免新禁令生效瞬间误判旧动作。
    for (const enemy of enemies) {
      if (!ball.alive) return;
      if (!enemy.alive || enemy.phaseUntil > tick) continue;

      const idKey = String(enemy.id);
      const nearWall =
        enemy.x <= BALL_RADIUS + 4
        || enemy.x >= width - BALL_RADIUS - 4
        || enemy.y <= BALL_RADIUS + 4
        || enemy.y >= height - BALL_RADIUS - 4;
      const touching = touchingIds(enemy, state.balls);
      const curLastAt = typeof enemy.roleState?.lastAt === 'number' ? enemy.roleState.lastAt : -1;
      const curAge = typeof enemy.roleState?.age === 'number' ? enemy.roleState.age : -1;

      let entry = rs.cards[idKey];
      if (!entry) {
        entry = {
          yellows: 0,
          lastFoulTick: -999,
          wasNearWall: nearWall,
          touching,
          prevLastAt: curLastAt,
          prevAge: curAge,
        };
        rs.cards[idKey] = entry;
        continue;
      }

      let violated = false;
      if (rs.rule === 'no_wall') {
        if (nearWall && !entry.wasNearWall) violated = true;
      } else if (rs.rule === 'no_cast') {
        if (curLastAt > entry.prevLastAt) violated = true;
        else if (curAge >= 0 && entry.prevAge >= 30 && curAge < entry.prevAge - 25) violated = true;
      } else if (rs.rule === 'no_touch') {
        if (touching.some((id) => !entry.touching.includes(id))) violated = true;
      }

      entry.wasNearWall = nearWall;
      entry.touching = touching;
      entry.prevLastAt = curLastAt;
      entry.prevAge = curAge;

      if (!violated || tick - entry.lastFoulTick < FOUL_COOLDOWN) continue;

      entry.lastFoulTick = tick;
      entry.yellows += 1;

      if (entry.yellows >= 2) {
        entry.yellows = 0;
        enemy.stasisUntil = Math.max(enemy.stasisUntil, tick + RED_STASIS_TICKS);
        rs.flashes.push({
          x: enemy.x,
          y: enemy.y,
          targetId: enemy.id,
          kind: 'red',
          tick,
          untilTick: tick + RED_STASIS_TICKS,
        });
        signal(ctx, ball, 'red', rs.rule, enemy);
        ctx.hit(ball, enemy, RED_DAMAGE, { kind: 'referee_red', reportHit: true });
      } else {
        rs.flashes.push({
          x: enemy.x,
          y: enemy.y,
          targetId: enemy.id,
          kind: 'yellow',
          tick,
          untilTick: tick + FLASH_TICKS,
        });
        signal(ctx, ball, 'yellow', rs.rule, enemy);
        ctx.hit(ball, enemy, YELLOW_DAMAGE, { kind: 'referee_red', reportHit: true });
      }
    }
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.rule = null;
    ball.roleState.flashes = [];
  },
  getTelemetry(ball, ctx) {
    const rs = ball.roleState;
    let yellowCount = 0;
    for (const c of Object.values(rs.cards ?? {})) {
      if ((c?.yellows ?? 0) > 0) yellowCount += c.yellows;
    }
    return {
      kind: 'referee',
      rule: rs.rule,
      ruleTicksRemaining: rs.rule ? Math.max(0, rs.ruleUntil - ctx.tick) : 0,
      yellowCount,
      castTicksRemaining: Math.max(0, PERIOD - rs.age),
    };
  },
};
