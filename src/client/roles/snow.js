import { noise, tone } from '../audio/voices.js';
import { BALL_RADIUS } from '../../config/constants.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, line, poly, TAU } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const SHELL_PER_SIZE = 2.4;
const PORTRAIT_SIZE = 4;
const LUMPS = 11;
const PILE_TICKS = 960;
const PILE_FADE_TICKS = 120;
const POP_TICKS = 16;
const SNOW = '#f4faff';
const SNOW_SHADE = '#c3dcf5';
const SCARF = '#e8475b';

/** 外层雪壳：一圈大小不一的雪团，随滚动转圈。 */
function drawShell(ctx, size, spin) {
  const reach = BALL_RADIUS + size * SHELL_PER_SIZE;
  circle(ctx, 0, 0, reach - 2, SNOW_SHADE);
  for (let i = 0; i < LUMPS; i++) {
    const angle = spin + (i / LUMPS) * TAU;
    const r = 7 + (i % 3) * 1.5;
    circle(ctx, Math.cos(angle) * (reach - r), Math.sin(angle) * (reach - r), r, i % 2 ? SNOW : '#e3f0fc');
  }
  circle(ctx, 0, 0, reach - 7, SNOW);
}

/** 一小堆雪：三团叠在一起，刚落地时弹出来，快化掉时变淡。 */
function drawPile(ctx, pile, tick) {
  const age = tick - pile.born;
  const pop = Math.min(1, 0.3 + (0.7 * age) / POP_TICKS);
  ctx.globalAlpha = 0.8 * Math.min(1, (PILE_TICKS - age) / PILE_FADE_TICKS);
  circle(ctx, pile.x, pile.y + 5, 24 * pop, '#8ec5ff40');
  circle(ctx, pile.x - 10, pile.y + 4, 9 * pop, SNOW_SHADE);
  circle(ctx, pile.x + 10, pile.y + 4, 9 * pop, SNOW_SHADE);
  circle(ctx, pile.x, pile.y - 2, 12 * pop, SNOW);
}

export const plugin = Object.freeze({
  roleKey: 'snow',
  palette: ROLE_PALETTE.snow,
  portrait: Object.freeze({ scale: 2.5, offsetX: 160, offsetY: 168 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([noise(700, 320, 0.09, 0.09), tone(150, 95, 0.1, 0.06)]),
    skills: Object.freeze({
      'snow_roll:smash': Object.freeze([noise(1100, 200, 0.22, 0.2), tone(170, 60, 0.22, 0.17)]),
      'snow_roll:giant': Object.freeze([tone(130, 210, 0.35, 0.1, 'triangle'), noise(300, 900, 0.35, 0.08)]),
      'snow_roll:gather': Object.freeze([noise(2100, 1300, 0.07, 0.08), tone(520, 690, 0.07, 0.05)]),
      'snow_roll:shed': Object.freeze([noise(2900, 1100, 0.1, 0.08)]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '雪球 ' + (t?.size ?? 0) + ' 级 · 雪堆 ' + (t?.piles ?? 0);
  },
  drawBody(ctx, frame) {
    const { ball, time = 0 } = frame;
    drawShell(ctx, ball.roleState?.size ?? PORTRAIT_SIZE, time * 2.6);
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    // 毛线帽和围巾压在雪壳上，个头再大也认得出来。
    poly(ctx, SCARF, -17, -22, 17, -22, 9, -41, -9, -41);
    line(ctx, -19, -22, 19, -22, '#ffffff', 6);
    circle(ctx, 0, -43, 6, '#ffffff');
    ctx.lineCap = 'round';
    line(ctx, -21, 20, 21, 20, SCARF, 7);
    line(ctx, 14, 21, 20 + Math.sin(time * 4) * 2, 36, SCARF, 7);
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball, snapshot }) {
    ctx.save();
    for (const pile of ball.roleState.piles ?? []) drawPile(ctx, pile, snapshot.tick);
    ctx.restore();
  },
});

export default plugin;
