import { noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, line, ring } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const WARN_TICKS = 30;
const SPREAD_TICKS = 30;
const COMBO_MAX = 5;
/** 连拍越高，声波颜色越热。 */
const COMBO_COLORS = Object.freeze(['#8fb7ff', '#8fe3ff', '#8dffc4', '#ffe36e', '#ffab4a', '#ff5f7e']);

function drawStick(ctx, side, lift) {
  ctx.save();
  ctx.translate(side * 34, -8);
  ctx.rotate(side * (0.5 + lift));
  line(ctx, 0, 14, 0, -26, '#e6c28d', 5);
  circle(ctx, 0, -28, 5, '#fff2d8');
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'drum',
  palette: ROLE_PALETTE.drum,
  portrait: Object.freeze({ scale: 2.5, offsetX: 160, offsetY: 168 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(180, 90, 0.12, 0.08)]),
    skills: Object.freeze({
      'drum_beat:beat': Object.freeze([tone(150, 48, 0.28, 0.24), noise(2600, 900, 0.05, 0.09)]),
      'drum_beat:frenzy': Object.freeze([
        ...[260, 230, 200, 170].map((hz, i) => tone(hz, hz / 2, 0.12, 0.13, 'triangle', i * 0.08)),
      ]),
      'drum_beat:miss': Object.freeze([
        tone(210, 150, 0.12, 0.08, 'square'),
        noise(1800, 1200, 0.05, 0.08, 0.1),
      ]),
      'skill_hit:drum_wave': Object.freeze([tone(240, 120, 0.1, 0.08, 'triangle')]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '连拍 ' + (t?.combo ?? 0) + '/' + COMBO_MAX + ' · 下一拍 ' + ((t?.castTicksRemaining ?? 0) / 120).toFixed(1) + ' 秒';
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    const combo = frame.ball.roleState?.combo ?? 0;
    const beat = Math.sin(t * (5 + combo * 1.6));
    drawStick(ctx, -1, beat * 0.28);
    drawStick(ctx, 1, -beat * 0.28);
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    // 鼓边一圈铆钉，亮起的颗数就是连拍数。
    for (let i = 0; i < COMBO_MAX; i++) {
      const angle = Math.PI / 2 + (i - (COMBO_MAX - 1) / 2) * 0.42;
      circle(ctx, Math.cos(angle) * 28, Math.sin(angle) * 28, 3.4, i < combo ? COMBO_COLORS[combo] : '#00000070');
    }
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball, snapshot }) {
    const { beats = [], combo = 0 } = ball.roleState;
    const color = COMBO_COLORS[combo];
    ctx.save();
    for (const beat of beats) {
      const age = snapshot.tick - beat.born;
      for (const { x, y, reach } of beat.waves) {
        if (age < WARN_TICKS) {
          // 预警：淡淡标出声波最远能到哪里。
          ctx.globalAlpha = 0.28 * (age / WARN_TICKS);
          ring(ctx, x, y, reach, color, 2);
          circle(ctx, x, y, 5, color);
          continue;
        }
        const p = Math.min(1, (age - WARN_TICKS) / SPREAD_TICKS);
        for (const lag of [0, 0.22, 0.44]) {
          if (p <= lag) continue;
          ctx.globalAlpha = (1 - p * 0.75) * (0.85 - lag * 1.4);
          ring(ctx, x, y, reach * (p - lag), color, 6 - lag * 8);
        }
      }
    }
    ctx.restore();
  },
});

export default plugin;
