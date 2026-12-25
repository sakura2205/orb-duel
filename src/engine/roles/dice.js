import { keepInside } from '../rules/arena.js';
import { launchAngle } from '../rules/ballistics.js';
// 赌徒（dice）引擎插件：命运骰盅、连击翻倍、三连 jackpot 与金币冲刺。
// 等价基线 src/skills/expansion/dice.js：600 tick 掷骰（六面），连击（同面连续）≥2
// 效果 ×2；恰好三连先结算 jackpot（+15 盾、28 枚 kind 'coin' 金币 n=4 满圆均布、
// 350+i×5 速 215 命），此后 180 tick 内在距 jackpot +54/+96/+138 tick 时向每名
// 存活球发射直飞王冠金币（kind 'crown' n=5，720 速 360 命，碰墙反弹）。六面：1 自损 3、2 回血 9、3 获盾 11、
// 4 四向骰弹（kind 'die' n=12）、5 弹射吸血骰命中后偷血、
// 6 六枚爆骰（前两枚取前两个存活球的预判落点并夹取到场内，其余场内随机点；
// 到期 blast 半径 95）。骰弹/金币/王冠由管线 fly 推进（边界反弹 + R+7 命中），
// 插件只发射与结算骰面逻辑；爆骰归 entities.boulders（非部署物，销毁无事件）。
// 掷骰时无存活目标：仅记账后整段提前返回（等价基线 return，跳过冲刺与爆骰结算）。
import { BALL_RADIUS, DT } from '../../config/constants.js';
import { othersOf } from '../rules/targeting.js';

const ROLL_PERIOD_TICKS = 600;
const SELF_HIT_DAMAGE = 3;
const HEAL_FACE_2 = 9;
const SHIELD_FACE_3 = 11;
const DIE_SHARD_COUNT = 4;
const DIE_SHARD_DAMAGE = 12;
const STEAL_DAMAGE = 17;
const BOMB_COUNT = 6;
const BOMB_DAMAGE = 10;
const BOMB_RADIUS = 95;
const BOMB_BASE_DELAY_TICKS = 50;
const BOMB_DELAY_STEP_TICKS = 16;
const BOMB_RANDOM_PAD = 30;
const JACKPOT_BONUS_SHIELD = 15;
const JACKPOT_COIN_COUNT = 28;
const JACKPOT_COIN_DAMAGE = 4;
/** 金币满圆均布角度分母（等价基线 (i × PI) / 14）。 */
const JACKPOT_COIN_ANGLE_DENOM = 14;
const JACKPOT_COIN_BASE_SPEED = 350;
const JACKPOT_COIN_SPEED_STEP = 5;
const JACKPOT_COIN_LIFE_TICKS = 215;
const JACKPOT_WINDOW_TICKS = 180;
/** 王冠金币三轮延迟（等价基线 volleys，round = 距 jackpot 的 tick 数）。 */
const CROWN_VOLLEY_DELAY_TICKS = [54, 96, 138];
const CROWN_DAMAGE = 5;
const CROWN_SPEED = 720;
const CROWN_LIFE_TICKS = 360;
/** 王冠发射角度偏移（(round − 1) × 0.14）。 */
const CROWN_VOLLEY_ANGLE_OFFSET = 0.14;

/** 三连 jackpot（等价基线 jackpot(p)：run 清零 → 记账 → 盾 → 28 枚金币）。 */
function jackpot(ctx, ball, rs) {
  const tick = ctx.tick;
  rs.run = 0;
  rs.jackAt = tick;
  rs.jackUntil = tick + JACKPOT_WINDOW_TICKS;
  ball.shield += JACKPOT_BONUS_SHIELD;
  for (let i = 0; i < JACKPOT_COIN_COUNT; i++) {
    ctx.launchShard(ball, ball, (i * Math.PI) / JACKPOT_COIN_ANGLE_DENOM, {
      kind: 'coin',
      n: JACKPOT_COIN_DAMAGE,
      speed: JACKPOT_COIN_BASE_SPEED + i * JACKPOT_COIN_SPEED_STEP,
      life: JACKPOT_COIN_LIFE_TICKS,
    });
  }
  ctx.emit('dice_jackpot', {
    ballId: ball.id,
    bonusShield: JACKPOT_BONUS_SHIELD,
    coinCount: JACKPOT_COIN_COUNT,
    damagePerCoin: JACKPOT_COIN_DAMAGE,
  });
}

/** 金币冲刺（等价基线 goldRush(p)：+54/+96/+138 tick 各向每名存活球发一枚王冠）。 */
function goldRush(ctx, ball, rs) {
  const round = CROWN_VOLLEY_DELAY_TICKS.indexOf(ctx.tick - rs.jackAt);
  if (round < 0) return;
  ctx.emit('dice_volley', { ballId: ball.id, round });
  for (const target of othersOf(ball, ctx.state)) {
    const angle = launchAngle(ctx, ball, target, CROWN_SPEED)
      + (round - 1) * CROWN_VOLLEY_ANGLE_OFFSET;
    ctx.launchShard(ball, ball, angle, {
      kind: 'crown',
      n: CROWN_DAMAGE,
      speed: CROWN_SPEED,
      life: CROWN_LIFE_TICKS,
    });
  }
}

/** 六枚爆骰落点（等价基线 face 6：前两枚预判锚点球落点，其余场内随机；rng 消耗
 * 顺序严格等价基线——i≥2 先 x 后 y 各消耗一次）。 */
function spawnBombs(ctx, ball, others, multiplier) {
  const { state } = ctx;
  const tick = ctx.tick;
  for (let i = 0; i < BOMB_COUNT; i++) {
    const anchor = others[i % others.length];
    const delay = BOMB_BASE_DELAY_TICKS + BOMB_DELAY_STEP_TICKS * i;
    const x = i < 2
      ? Math.max(BALL_RADIUS, Math.min(state.width - BALL_RADIUS, anchor.x + anchor.vx * delay * DT))
      : BOMB_RANDOM_PAD + ctx.rng.next() * (state.width - BOMB_RANDOM_PAD * 2);
    const y = i < 2
      ? Math.max(BALL_RADIUS, Math.min(state.height - BALL_RADIUS, anchor.y + anchor.vy * delay * DT))
      : BOMB_RANDOM_PAD + ctx.rng.next() * (state.height - BOMB_RANDOM_PAD * 2);
    const bomb = ctx.spawnEntity('boulders', {
      kind: 'bomb',
      ownerId: ball.id,
      x,
      y,
      n: BOMB_DAMAGE * multiplier,
      endTick: tick + delay,
    }, delay);
    keepInside(state.edges, bomb, BALL_RADIUS);
  }
}

export const dicePlugin = {
  roleKey: 'dice',
  initRoleState() {
    return { age: 0, lastAt: -1, face: null, run: 0, jackAt: -1, jackUntil: -1 };
  },
  onTick(ball, ctx) {
    const { state } = ctx;
    const tick = state.tick;
    const rs = ball.roleState;
    const others = othersOf(ball, state);
    // ① 掷骰（等价基线 ready(600)，冻结/咬合暂停）
    if (ctx.ready(ball, ROLL_PERIOD_TICKS)) {
      const face = 1 + ctx.randomInt(6);
      rs.run = face === rs.face ? rs.run + 1 : 1;
      rs.face = face;
      ctx.cast(ball);
      const multiplier = rs.run >= 2 ? 2 : 1;
      ctx.emit('dice_roll', { ballId: ball.id, face, streak: rs.run });
      const target = others
        .slice()
        .sort((a, c) => Math.hypot(a.x - ball.x, a.y - ball.y) - Math.hypot(c.x - ball.x, c.y - ball.y))[0]
        ?? null;
      // 无存活目标：仅记账后整段返回（等价基线 return：跳过金币冲刺与爆骰结算）
      if (!target) return;
      const dir = Math.atan2(target.y - ball.y, target.x - ball.x);
      if (rs.run === 3) jackpot(ctx, ball, rs);
      switch (face) {
        case 1:
          // 自损（等价基线 hit(p, p, ...)；来源 = 自身，不进镜像记忆链）
          ctx.hit(ball, ball, SELF_HIT_DAMAGE * multiplier, { kind: 'dice_self' });
          break;
        case 2:
          ctx.heal(ball, HEAL_FACE_2 * multiplier, 'dice_face2');
          break;
        case 3:
          ball.shield += SHIELD_FACE_3 * multiplier;
          break;
        case 4:
          for (let i = 0; i < DIE_SHARD_COUNT; i++) {
            ctx.launchShard(ball, ball, dir + (i * Math.PI) / 2, {
              kind: 'die',
              n: DIE_SHARD_DAMAGE * multiplier,
            });
          }
          break;
        case 5: {
          const angle = launchAngle(ctx, ball, ctx.pickRandom(others), 680, 0.16);
          ctx.launchShard(ball, ball, angle, { kind: 'leech', n: STEAL_DAMAGE * multiplier, speed: 680, life: 240 });
          break;
        }
        case 6:
          spawnBombs(ctx, ball, others, multiplier);
          break;
        default:
          break;
      }
    }
    // ② 金币冲刺（等价基线 if (k.jack > clock()) goldRush(p)）
    if (rs.jackUntil > tick) goldRush(ctx, ball, rs);
    // ③ 爆骰到期结算（等价基线 units filter：到期 → blast(95, n) 后移除，按出生序）
    const bombs = state.entities.boulders.filter(
      (record) => record.kind === 'bomb' && record.ownerId === ball.id,
    );
    for (const bomb of bombs) {
      if (tick < bomb.endTick) continue;
      ctx.blast(ball, bomb, BOMB_RADIUS, bomb.n, { kind: 'dice_bomb' });
      ctx.destroyEntity(bomb);
    }
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball, ctx) {
    ctx.clearOwned('boulders', ball.id, 'bomb');
  },
  getTelemetry(ball) {
    const rs = ball.roleState;
    return {
      kind: 'dice',
      face: rs.face ?? null,
      rollTicksRemaining: Math.max(0, ROLL_PERIOD_TICKS - (rs.age ?? 0)),
      shield: ball.shield,
    };
  },
  tickOrder: 160,
};
