// 套娃：每掉一截血就脱一层壳，自己变小变快、更难打中；脱下的壳和里面的小娃娃朝随机方向滚走，撞到人就碎。
import { DT } from '../../config/constants.js';
import { bounceInArena } from '../rules/arena.js';
import { enemiesOf, isTouching } from '../rules/targeting.js';

const TAU = Math.PI * 2;
const LAYERS = 4;
const PACE_PER_LAYER = 0.14;
const DODGE_PER_LAYER = 0.08;

const PERIOD = 360;
const FIRST_DELAY = 150;
const TOSS_SPEED = 380;
const TOSS_SPEED_SPREAD = 160;
const DOLL_RADIUS = 11;
const DOLL_DAMAGE = 5;
const DOLL_TICKS = 420;

const SHELL_SPEED = 430;
const SHELL_RADIUS = 24;
const SHELL_DAMAGE = 12;
const SHELL_TICKS = 960;
const SHELLS_PER_SHED = 2;      // 上下两半

function signal(ctx, ball, action, at) {
  ctx.emit('doll_split', { ballId: ball.id, action, x: at.x, y: at.y });
}

function rollOut(ctx, ball, { isShell, speed, radius, damage, lifeTicks }) {
  const angle = ctx.rng.next() * TAU;
  ball.roleState.rollers.push({
    x: ball.x, y: ball.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, isShell, radius, damage, lifeTicks,
  });
}

/** 层数越靠里，一次滚出来的小娃娃越多。 */
function tossDolls(ctx, ball) {
  for (let i = 0; i <= ball.roleState.layer; i++) {
    rollOut(ctx, ball, {
      isShell: false,
      speed: TOSS_SPEED + ctx.rng.next() * TOSS_SPEED_SPREAD,
      radius: DOLL_RADIUS,
      damage: DOLL_DAMAGE,
      lifeTicks: DOLL_TICKS,
    });
  }
  ctx.cast(ball);
  signal(ctx, ball, 'toss', ball);
}

function shedShell(ctx, ball) {
  ball.roleState.layer += 1;
  for (let i = 0; i < SHELLS_PER_SHED; i++) {
    rollOut(ctx, ball, {
      isShell: true, speed: SHELL_SPEED, radius: SHELL_RADIUS, damage: SHELL_DAMAGE, lifeTicks: SHELL_TICKS,
    });
  }
  signal(ctx, ball, 'shed_shell', ball);
}

function moveRollers(ctx, ball) {
  const rs = ball.roleState;
  const enemies = enemiesOf(ball, ctx.state);
  const rolling = [];
  for (const roller of rs.rollers) {
    roller.x += roller.vx * DT;
    roller.y += roller.vy * DT;
    bounceInArena(roller, roller.radius, ctx.state);
    roller.lifeTicks -= 1;
    const struck = enemies.find((enemy) => isTouching(roller, roller.radius, enemy, ctx.tick));
    if (struck) {
      if (roller.isShell) signal(ctx, ball, 'crack', roller);
      ctx.hit(ball, struck, roller.damage, { kind: roller.isShell ? 'doll_shell' : 'doll_mini', reportHit: true });
      if (!ball.alive) return;
    } else if (roller.lifeTicks > 0) rolling.push(roller);
  }
  rs.rollers = rolling;
}

export const dollPlugin = {
  roleKey: 'doll',
  tickOrder: 71,
  initRoleState: () => ({ age: PERIOD - FIRST_DELAY, layer: 0, rollers: [] }),
  getSpeedMultiplier(ball) {
    return 1 + ball.roleState.layer * PACE_PER_LAYER;
  },
  onTick(ball, ctx) {
    const rs = ball.roleState;
    while (rs.layer < LAYERS - 1 && ball.hp <= ball.maxHp * (1 - (rs.layer + 1) / LAYERS)) shedShell(ctx, ball);
    if (ctx.ready(ball, PERIOD)) tossDolls(ctx, ball);
    moveRollers(ctx, ball);
  },
  onWallBounce() { return 0; },
  onBallCollision() {},
  /** 越小越容易闪开，概率随层数上涨。 */
  onBeforeDamage(ball, { amount, isPiercing }, ctx) {
    const { layer } = ball.roleState;
    if (isPiercing || amount <= 0 || !layer || ctx.rng.next() >= layer * DODGE_PER_LAYER) return undefined;
    signal(ctx, ball, 'dodge', ball);
    return { amount: 0 };
  },
  onAfterDamage() {},
  onEliminated(ball) {
    ball.roleState.rollers = [];
  },
  getTelemetry(ball) {
    const { age, layer } = ball.roleState;
    return { kind: 'doll', layers: LAYERS - layer, castTicksRemaining: Math.max(0, PERIOD - age) };
  },
};
