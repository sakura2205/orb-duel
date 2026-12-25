// 鼓手：每一拍在几个随机位置震出声波。这一拍打中人，下一拍就更快；打空就乱了拍子从头再来。
import { isOpenSpot, randomSpot } from '../rules/placement.js';
import { enemiesOf, isTouching } from '../rules/targeting.js';

const PERIOD = 168;
const PERIOD_STEP = 18;
const COMBO_MAX = 5;
const WAVES = 3;
const WARN_TICKS = 30;
const SPREAD_TICKS = 30;
const REACH_MIN = 80;
const REACH_SPREAD = 70;
const SPOT_MARGIN = 40;
const DAMAGE = 7;
// 伪随机：一拍里有一圈落在敌人附近的概率从零起，每打空一拍加两成半，打中后重置。
const LUCK_STEP = 0.25;
const NEAR_SPREAD = 110;

const periodOf = (combo) => PERIOD - combo * PERIOD_STEP;

function signal(ctx, ball, action, at) {
  ctx.emit('drum_beat', { ballId: ball.id, action, x: at.x, y: at.y });
}

/** 随机一名敌人附近的落点，方向与远近随机；落到场外或障碍上时返回 null。 */
function spotNearEnemy(ctx, ball) {
  const enemies = enemiesOf(ball, ctx.state);
  if (!enemies.length) return null;
  const { x, y } = ctx.pickRandom(enemies);
  const angle = ctx.rng.next() * Math.PI * 2;
  const offset = ctx.rng.next() * NEAR_SPREAD;
  const spot = { x: x + Math.cos(angle) * offset, y: y + Math.sin(angle) * offset };
  return isOpenSpot(ctx.state, spot, SPOT_MARGIN, 0) ? spot : null;
}

/** 新的一拍：几圈声波的位置与大小各自随机，亮起预警后才扩散。 */
function strikeBeat(ctx, ball) {
  const waves = [];
  const isLucky = ctx.rng.next() < ball.roleState.luck;
  for (let i = 0; i < WAVES; i++) {
    const near = isLucky && i === 0 ? spotNearEnemy(ctx, ball) : null;
    const spot = near ?? randomSpot(ctx, SPOT_MARGIN, 0);
    if (spot) waves.push({ ...spot, reach: REACH_MIN + ctx.rng.next() * REACH_SPREAD });
  }
  ball.roleState.beats.push({ born: ctx.tick, waves, hitIds: [] });
  ctx.cast(ball);
}

/** 声波扫到的敌人受伤；同一拍对同一敌人只算一次。 */
function spreadBeat(ctx, ball, beat) {
  const age = ctx.tick - beat.born - WARN_TICKS;
  if (age < 0) return;
  if (age === 0) signal(ctx, ball, 'beat', ball);
  for (const enemy of enemiesOf(ball, ctx.state)) {
    if (beat.hitIds.includes(enemy.id)) continue;
    const struck = beat.waves.some((wave) => isTouching(wave, (wave.reach * age) / SPREAD_TICKS, enemy, ctx.tick));
    if (!struck) continue;
    beat.hitIds.push(enemy.id);
    ctx.hit(ball, enemy, DAMAGE, { kind: 'drum_wave', reportHit: true });
    if (!ball.alive) return;
  }
}

/** 一拍结束：打中过人就提速，否则拍子归零，下一拍更容易落在敌人附近。 */
function closeBeat(ctx, ball, beat) {
  const rs = ball.roleState;
  if (beat.hitIds.length) {
    rs.luck = 0;
    if (rs.combo === COMBO_MAX) return;
    rs.combo += 1;
    if (rs.combo === COMBO_MAX) signal(ctx, ball, 'frenzy', ball);
  } else {
    if (rs.combo > 1) signal(ctx, ball, 'miss', ball);
    rs.combo = 0;
    rs.luck = Math.min(1, rs.luck + LUCK_STEP);
  }
}

export const drumPlugin = {
  roleKey: 'drum',
  tickOrder: 66,
  initRoleState: () => ({ age: 60, combo: 0, luck: 0, beats: [] }),
  onTick(ball, ctx) {
    const rs = ball.roleState;
    if (ctx.ready(ball, periodOf(rs.combo))) strikeBeat(ctx, ball);
    const isOver = (beat) => ctx.tick - beat.born >= WARN_TICKS + SPREAD_TICKS;
    for (const beat of rs.beats) {
      spreadBeat(ctx, ball, beat);
      if (!ball.alive) return;
      if (isOver(beat)) closeBeat(ctx, ball, beat);
    }
    rs.beats = rs.beats.filter((beat) => !isOver(beat));
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.beats = [];
  },
  getTelemetry(ball) {
    const { age, combo } = ball.roleState;
    return { kind: 'drum', combo, castTicksRemaining: Math.max(0, periodOf(combo) - age) };
  },
};
