import { noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, line, poly } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const DUD_ARM_TICKS = 60;
/** 每枚烟花的 [主色, 亮芯]，下标即引擎给出的 hue。 */
const HUES = Object.freeze([
  Object.freeze(['#ff4fa3', '#ffe0f0']),
  Object.freeze(['#ffc93d', '#fff6d0']),
  Object.freeze(['#45e0ff', '#e2fbff']),
  Object.freeze(['#6dff8a', '#e6ffec']),
  Object.freeze(['#b07bff', '#f0e6ff']),
  Object.freeze(['#ff7a45', '#ffe7d9']),
]);

/** 沿 +x 方向的小火箭，尾焰随时间抖动。 */
function drawRocket(ctx, size, color, flame) {
  const s = size / 10;
  if (flame > 0) {
    poly(ctx, '#ff9b3d', -9 * s, -4 * s, -(14 + flame * 8) * s, 0, -9 * s, 4 * s);
    poly(ctx, '#fff1b8', -9 * s, -2 * s, -(11 + flame * 4) * s, 0, -9 * s, 2 * s);
  }
  poly(ctx, '#f3f5fa', -9 * s, -4 * s, 6 * s, -4 * s, 6 * s, 4 * s, -9 * s, 4 * s);
  poly(ctx, color, 6 * s, -5.5 * s, 15 * s, 0, 6 * s, 5.5 * s);
  poly(ctx, color, -9 * s, -4 * s, -5 * s, -4 * s, -11 * s, -9 * s);
  poly(ctx, color, -9 * s, 4 * s, -5 * s, 4 * s, -11 * s, 9 * s);
  poly(ctx, color, -3 * s, -4 * s, 1 * s, -4 * s, 1 * s, 4 * s, -3 * s, 4 * s);
}

function placed(ctx, x, y, angle, draw) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  draw();
  ctx.restore();
}

export const plugin = Object.freeze({
  roleKey: 'firework',
  palette: ROLE_PALETTE.firework,
  portrait: Object.freeze({ scale: 2.6, offsetX: 160, offsetY: 168 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(600, 980, 0.1, 0.07, 'triangle')]),
    skills: Object.freeze({
      'firework_burst:launch': Object.freeze([tone(480, 1900, 0.4, 0.06), noise(1200, 3600, 0.35, 0.05)]),
      'firework_burst:ring': Object.freeze([noise(2200, 260, 0.3, 0.17), tone(1320, 1300, 0.3, 0.05)]),
      'firework_burst:cross': Object.freeze([noise(2200, 260, 0.2, 0.15), noise(2800, 400, 0.2, 0.13, 0.1)]),
      'firework_burst:spiral': Object.freeze([
        noise(2000, 300, 0.22, 0.14),
        noise(5200, 3800, 0.04, 0.09, 0.12),
        noise(4600, 3400, 0.04, 0.08, 0.19),
        noise(5600, 4000, 0.04, 0.08, 0.25),
      ]),
      'firework_burst:dud': Object.freeze([tone(420, 90, 0.3, 0.09, 'triangle')]),
      'firework_burst:dud_blast': Object.freeze([noise(1500, 90, 0.4, 0.26), tone(130, 38, 0.38, 0.22)]),
      'skill_hit:firework_spark': Object.freeze([noise(4200, 2600, 0.05, 0.11)]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    const duds = (t?.duds ?? 0) > 0 ? ' · 哑弹 ' + t.duds : '';
    return '烟花 ' + Math.ceil((t?.castTicksRemaining ?? 0) / 120) + ' 秒' + duds;
  },
  drawBody(ctx, frame) {
    const t = frame.time ?? 0;
    // 背后斜插三支火箭，外圈彩色火星闪烁。
    for (const [i, angle] of [-2.2, -Math.PI / 2, -0.94].entries()) {
      placed(ctx, Math.cos(angle) * 33, Math.sin(angle) * 33, angle, () => drawRocket(ctx, 9, HUES[i][0], 0));
    }
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4 + t * 0.9;
      const twinkle = 0.5 + 0.5 * Math.sin(t * 9 + i * 2.1);
      circle(ctx, Math.cos(angle) * 38, Math.sin(angle) * 38, 1 + twinkle * 2, HUES[i % HUES.length][0]);
    }
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    drawOrbHp(ctx, frame);
  },
  drawUnderlay(ctx, { ball, snapshot }) {
    for (const dud of ball.roleState.duds ?? []) {
      const armed = snapshot.tick - dud.born >= DUD_ARM_TICKS;
      circle(ctx, dud.x, dud.y, 17, '#ff7a4526');
      placed(ctx, dud.x, dud.y, dud.angle, () => drawRocket(ctx, 11, HUES[dud.hue][0], 0));
      if (armed && snapshot.tick % 40 < 20) circle(ctx, dud.x, dud.y, 4, '#ff3b3b');
    }
  },
  drawEntity(ctx, { ball, snapshot, time = 0, sprites }) {
    const rs = ball.roleState;
    for (const rocket of rs.rockets ?? []) {
      const flame = 0.6 + 0.4 * Math.sin(time * 60);
      // 尾迹：越远越小、越淡的火星。
      ctx.save();
      for (let i = 1; i <= 7; i++) {
        const back = i * 0.022;
        const wobble = Math.sin(time * 40 + i * 1.9) * i * 0.7;
        ctx.globalAlpha = 0.85 - i * 0.1;
        circle(ctx, rocket.x - rocket.vx * back + wobble, rocket.y - rocket.vy * back - wobble, 4.4 - i * 0.5, '#ffb45e');
      }
      ctx.restore();
      placed(ctx, rocket.x, rocket.y, Math.atan2(rocket.vy, rocket.vx), () => {
        drawRocket(ctx, 17, HUES[rocket.hue][0], flame);
      });
    }
    ctx.save();
    ctx.lineCap = 'round';
    for (const spark of rs.sparks ?? []) {
      const left = spark.lifeTicks / spark.maxLife;
      const [color, core] = HUES[spark.hue];
      const tail = 0.11;
      // 临近熄灭时一闪一闪。
      ctx.globalAlpha = left < 0.35 && snapshot.tick % 6 < 3 ? 0.35 : Math.min(1, left * 2.2);
      sprites?.drawGlow?.(ctx, spark.x, spark.y, 20, color, 0.75);
      line(ctx, spark.x - spark.vx * tail, spark.y - spark.vy * tail, spark.x, spark.y, color, 5);
      circle(ctx, spark.x, spark.y, 2.5 + 3 * left, core);
    }
    ctx.restore();
  },
});

export default plugin;
