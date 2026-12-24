import { ROLE_CATALOG } from '../../config/catalog.js';
import { BALL_RADIUS, BASE_SPEED } from '../../config/constants.js';
import { dist, nearestEnemies } from '../rules/targeting.js';
import { applyChill } from './frost.js';

const COPY_DURATION = 720;
const SWITCH_COOLDOWN = 180;
const SKILL_INTERVAL = 240;
const SWITCH_SHIELD_GAIN = 3;
const SWITCH_SHIELD_MAX = 9;

const COPYABLE_POOL = ROLE_CATALOG
  .map((m) => m.key)
  .filter((key) => key !== 'mimic');

function signal(ctx, ball, action, roleKey, at = ball) {
  ctx.emit('mimic_copy', { ballId: ball.id, action, roleKey, x: at.x, y: at.y });
}

function switchForm(ctx, ball, newKey, at = ball) {
  const rs = ball.roleState;
  const changed = rs.copiedKey !== newKey;
  rs.copiedKey = newKey;
  rs.copyUntil = ctx.tick + COPY_DURATION;
  rs.switchReadyAt = ctx.tick + SWITCH_COOLDOWN;
  rs.skillAge = 0;
  rs.swordStacks = 0;
  if (changed && ball.shield < SWITCH_SHIELD_MAX) {
    ball.shield = Math.min(SWITCH_SHIELD_MAX, ball.shield + SWITCH_SHIELD_GAIN);
  }
  ctx.cast(ball);
  signal(ctx, ball, 'copy', newKey, at);
}

function pickRandomForm(ctx, ball, enemies) {
  const rs = ball.roleState;
  // 50% 优先从场上存在的其他真实角色中随机抽，否则从全图鉴随机抽（避开当前形态）
  const arenaKeys = [...new Set(
    enemies
      .map((e) => e.roleKey)
      .filter((k) => k !== 'dummy' && k !== 'mimic' && k !== rs.copiedKey),
  )];
  if (arenaKeys.length && ctx.rng.next() < 0.5) {
    return ctx.pickRandom(arenaKeys);
  }
  const pool = COPYABLE_POOL.filter((k) => k !== rs.copiedKey);
  return ctx.pickRandom(pool) ?? 'dice';
}

/** 施放当前模仿形态的招牌技能（全走确定性 RNG，无追踪导弹/必中）。 */
function castCopiedSkill(ctx, ball, key, enemies) {
  const tick = ctx.tick;
  const angle = ctx.rng.next() * Math.PI * 2;
  signal(ctx, ball, 'cast', key, ball);

  switch (key) {
    case 'frost': {
      ctx.launchShard(ball, ball, angle, { kind: 'stored_ice', speed: 680, life: 240, n: 0 });
      return;
    }
    case 'dice': {
      const face = ctx.randomInt(6) + 1;
      if (face === 1) ctx.applyDamage(ball, 3, { source: null, kind: 'mimic_skill' });
      else if (face === 2) ctx.heal(ball, 9, 'mimic_skill');
      else if (face === 3) ball.shield = Math.min(16, ball.shield + 9);
      else {
        const count = face === 6 ? 5 : 3;
        for (let i = 0; i < count; i++) {
          ctx.launchShard(ball, ball, angle + (i * Math.PI * 2) / count, {
            kind: 'coin', speed: 540, life: 220, n: 7,
          });
        }
      }
      return;
    }
    case 'ghost': {
      ball.phaseUntil = Math.max(ball.phaseUntil, tick + 150);
      ctx.launchShard(ball, ball, angle, { kind: 'wisp', speed: 580, life: 240, n: 10 });
      return;
    }
    case 'wind':
    case 'tide': {
      ctx.blast(ball, ball, 130, 8, { kind: 'mimic_skill', variant: key });
      for (const e of enemies) {
        if (dist(ball, e) <= 130 + BALL_RADIUS) {
          const a = Math.atan2(e.y - ball.y, e.x - ball.x);
          e.vx = Math.cos(a) * BASE_SPEED * 1.8;
          e.vy = Math.sin(a) * BASE_SPEED * 1.8;
        }
      }
      return;
    }
    case 'bomber':
    case 'ember':
    case 'rock':
    case 'gravity':
    case 'origami':
    case 'bubble':
    case 'builder': {
      ctx.blast(ball, ball, 118, 10, { kind: 'mimic_skill', variant: key });
      return;
    }
    case 'parasite':
    case 'hunter': {
      ctx.blast(ball, ball, 130, 12, { kind: 'mimic_skill', variant: key });
      return;
    }
    case 'garden':
    case 'vampire':
    case 'brew':
    case 'time': {
      ctx.heal(ball, 3, 'mimic_skill');
      ctx.blast(ball, ball, 125, 10, { kind: 'mimic_skill', variant: key });
      return;
    }
    case 'shield':
    case 'chest': {
      ball.shield = Math.min(SWITCH_SHIELD_MAX, ball.shield + 2);
      ctx.blast(ball, ball, 120, 12, { kind: 'mimic_skill', variant: key });
      for (const offset of [-0.35, 0.35]) {
        ctx.launchShard(ball, ball, angle + offset, {
          kind: 'coin', speed: 600, life: 240, n: 7,
        });
      }
      return;
    }
    case 'rage':
    case 'gladiator': {
      ball.surfUntil = Math.max(ball.surfUntil, tick + 120);
      ctx.blast(ball, ball, 90, 9, { kind: 'mimic_skill', variant: key });
      return;
    }
    default: {
      // 缝魂师、蜂群、分裂、镜像、磁刃、雷鸣、魅心、时空、瘟疫、傀儡、琥珀等：朝随机扇形发射 3 枚弹射光弹
      for (let i = -1; i <= 1; i++) {
        ctx.launchShard(ball, ball, angle + i * 0.28, {
          kind: 'cell', speed: 580, life: 220, n: 6,
        });
      }
    }
  }
}

export const mimicPlugin = {
  roleKey: 'mimic',
  tickOrder: 54,
  initRoleState: () => ({
    age: 0,
    copiedKey: null,
    copyUntil: -1,
    switchReadyAt: -1,
    skillAge: 0,
    swordStacks: 0,
  }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    const { state, tick } = ctx;
    const enemies = nearestEnemies(ball, state);

    // 形态到期或开局 6 秒未切换：随机变身为其他角色。
    if ((rs.copiedKey && tick >= rs.copyUntil) || (!rs.copiedKey && ctx.ready(ball, COPY_DURATION))) {
      rs.age = 0;
      const nextKey = pickRandomForm(ctx, ball, enemies);
      switchForm(ctx, ball, nextKey, ball);
      return;
    }

    if (!rs.copiedKey) return;

    // 模仿期间按节奏真实施放当前形态招牌技能。
    if (ball.frozenTicks <= 0 && ball.grappledById == null) {
      rs.skillAge += 1;
      if (rs.skillAge >= SKILL_INTERVAL && enemies.length) {
        rs.skillAge = 0;
        castCopiedSkill(ctx, ball, rs.copiedKey, enemies);
      }
    }
  },
  onWallBounce(ball, _info, ctx) {
    const rs = ball.roleState;
    if (rs.copiedKey === 'sword') {
      rs.swordStacks = Math.min(10, (rs.swordStacks ?? 0) + 1);
      return rs.swordStacks;
    }
    if (rs.copiedKey === 'tide') {
      ball.surfUntil = Math.max(ball.surfUntil, ctx.tick + 60);
      ctx.blast(ball, ball, 96, 6, { kind: 'mimic_skill', variant: 'tide' });
      return 0;
    }
    return 0;
  },
  onBallCollision(ball, other, ctx) {
    const rs = ball.roleState;
    const tick = ctx.tick;
    if (!other.alive || other.factionId === ball.factionId) return;

    // 模仿剑客形态时的近战蓄势斩
    if (rs.copiedKey === 'sword' && rs.swordStacks > 0) {
      const dmg = 1 + rs.swordStacks * 3;
      rs.swordStacks = 0;
      ctx.hit(ball, other, dmg, { kind: 'mimic_skill', reportHit: true });
      if (!ball.alive || !other.alive) return;
    } else if (rs.copiedKey === 'frost') {
      applyChill(ctx, ball, other);
    }

    // 接触偷师：碰撞到真实角色且冷却就绪时，立即模仿对方的技能与配色！
    if (
      tick >= rs.switchReadyAt
      && other.roleKey !== 'dummy'
      && other.roleKey !== 'mimic'
    ) {
      switchForm(ctx, ball, other.roleKey, other);
    }
  },
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.copiedKey = null;
    ball.roleState.copyUntil = -1;
  },
  getTelemetry(ball, ctx) {
    const rs = ball.roleState;
    return {
      kind: 'mimic',
      copiedKey: rs.copiedKey,
      copyTicksRemaining: rs.copiedKey ? Math.max(0, rs.copyUntil - ctx.tick) : 0,
      castTicksRemaining: rs.copiedKey
        ? Math.max(0, SKILL_INTERVAL - rs.skillAge)
        : Math.max(0, COPY_DURATION - rs.age),
    };
  },
};
