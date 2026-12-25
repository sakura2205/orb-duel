import { chime, noise, tone } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, label, line, poly } from '../render/primitives.js';
import { drawOrbShell, drawOrbHp } from '../render/orb-base.js';

const MOOD_NAMES = Object.freeze({ stroll: '闲逛', nap: '睡觉', frenzy: '炸毛', vase: '推花瓶' });
const FUR = '#f2a65a';
const STRIPE = '#b9682a';
const SPIKES = 9;

function drawVase(ctx, x, y, tilt) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  poly(ctx, '#4f8fd6', -5, -12, 5, -12, 4, -6, 10, 2, 6, 12, -6, 12, -10, 2, -4, -6);
  line(ctx, -8, 1, 8, 1, '#d9ecff', 2);
  ctx.restore();
}

function drawTail(ctx, sway, isFrenzy) {
  ctx.beginPath();
  ctx.moveTo(-14, 4);
  ctx.quadraticCurveTo(-30, 2 + sway, -28, -16 + sway);
  ctx.lineWidth = isFrenzy ? 9 : 5;
  ctx.lineCap = 'round';
  ctx.strokeStyle = STRIPE;
  ctx.stroke();
}

/** 睡觉时蜷成一团，炸毛时竖起一圈毛。 */
function drawCat(ctx, cat, time) {
  const isFrenzy = cat.mood === 'frenzy';
  const isNapping = cat.mood === 'nap';
  ctx.save();
  ctx.translate(cat.x, cat.y);
  if (cat.vx < 0) ctx.scale(-1, 1);
  if (isFrenzy) {
    for (let i = 0; i < SPIKES; i++) {
      const angle = (i / SPIKES) * Math.PI * 2 + Math.sin(time * 30) * 0.06;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      poly(ctx, STRIPE, c * 24, s * 21, c * 13 - s * 5, s * 12 + c * 5, c * 13 + s * 5, s * 12 - c * 5);
    }
  }
  drawTail(ctx, isNapping ? 14 : Math.sin(time * (isFrenzy ? 26 : 4)) * 4, isFrenzy);
  ctx.save();
  ctx.scale(1, isNapping ? 0.72 : 0.84);
  circle(ctx, -2, 5, 16, FUR);
  ctx.restore();
  for (const x of [-10, -4, 2]) line(ctx, x, -7, x - 1, 0, STRIPE, 2.5);
  const headY = isNapping ? 3 : -5;
  poly(ctx, FUR, 3, headY - 6, 5, headY - 18, 12, headY - 9);
  poly(ctx, FUR, 21, headY - 6, 20, headY - 18, 13, headY - 9);
  circle(ctx, 12, headY, 11, FUR);
  for (const x of [8, 16]) {
    if (isNapping) line(ctx, x - 2.5, headY, x + 2.5, headY, '#3a2413', 1.8);
    else circle(ctx, x, headY - 1, isFrenzy ? 3 : 2, isFrenzy ? '#d7ff57' : '#3a2413');
  }
  circle(ctx, 12, headY + 4, 1.6, '#e8728a');
  ctx.restore();
  if (isNapping) label(ctx, 'z', cat.x + 24, cat.y - 20 - ((time * 12) % 12), '#cfe0ff', 14);
}

export const plugin = Object.freeze({
  roleKey: 'cat',
  palette: ROLE_PALETTE.cat,
  portrait: Object.freeze({ scale: 2.6, offsetX: 160, offsetY: 172 }),
  needsTargetAngle: false,
  audioProfile: Object.freeze({
    bounce: Object.freeze([tone(480, 620, 0.07, 0.06, 'triangle')]),
    skills: Object.freeze({
      'cat_mood:nap': Object.freeze([tone(620, 380, 0.4, 0.05, 'triangle')]),
      'cat_mood:vase': Object.freeze([tone(560, 860, 0.12, 0.07, 'triangle'), tone(860, 640, 0.18, 0.07, 'triangle', 0.12)]),
      'cat_mood:frenzy': Object.freeze([noise(4200, 6000, 0.3, 0.13), tone(700, 1300, 0.22, 0.09, 'sawtooth')]),
      'cat_mood:smash_vase': Object.freeze([
        noise(5200, 2200, 0.16, 0.18), ...chime([2350, 1870, 2790], { step: 0.05, len: 0.09, vol: 0.06, type: 'triangle' }),
      ]),
      'cat_mood:scratch': Object.freeze([
        noise(3600, 1500, 0.05, 0.15), noise(3300, 1400, 0.05, 0.14, 0.05), noise(3000, 1300, 0.05, 0.13, 0.1),
      ]),
      'cat_mood:purr': Object.freeze(chime([92, 104, 92, 104, 92], { step: 0.07, len: 0.06, vol: 0.12, type: 'triangle' })),
      'cat_mood:grumpy': Object.freeze([tone(820, 430, 0.2, 0.11, 'sawtooth')]),
      'skill_hit:cat_shard': Object.freeze([tone(2600, 1900, 0.05, 0.08, 'triangle'), noise(4800, 3000, 0.04, 0.07)]),
    }),
  }),
  formatDemoBadge() { return '技能演示'; },
  formatTelemetry(t) {
    return '猫在' + (MOOD_NAMES[t?.mood] ?? MOOD_NAMES.stroll);
  },
  drawBody(ctx, frame) {
    // 猫耳发箍、胡须和挂着小鱼的项圈。
    for (const side of [1, -1]) {
      poly(ctx, STRIPE, side * 8, -24, side * 23, -43, side * 27, -14);
      poly(ctx, '#ffd0d8', side * 13, -24, side * 21, -36, side * 23, -19);
    }
    drawOrbShell(ctx, frame, { innerRing: true, expansionShieldRing: true });
    for (const side of [1, -1]) for (const y of [4, 10]) line(ctx, side * 21, y, side * 36, y + (y - 7) * 0.8, '#fff1df', 1.8);
    line(ctx, -17, 22, 17, 22, '#d8455c', 5);
    poly(ctx, '#8fd3ff', -8, 29, 0, 24, 8, 29, 0, 34);
    poly(ctx, '#8fd3ff', 7, 29, 14, 24, 14, 34);
    drawOrbHp(ctx, frame);
  },
  drawEntity(ctx, { ball, snapshot, time = 0 }) {
    const { cat = null, shards = [] } = ball.roleState;
    for (const { x, y, lifeTicks } of shards) {
      const spin = lifeTicks * 0.2;
      const [c, s] = [Math.cos(spin) * 9, Math.sin(spin) * 9];
      poly(ctx, '#8fc1f5', x + c, y + s, x - s * 0.6, y + c * 0.6, x - c * 0.7, y - s * 0.7);
    }
    if (!cat) return;
    if (cat.mood === 'vase') {
      // 花瓶越推越斜，倒下时碎开。
      const left = Math.max(0, cat.until - snapshot.tick) / (cat.until - cat.since);
      drawVase(ctx, cat.x + 26, cat.y - 2, (1 - left) * 1.3);
    }
    drawCat(ctx, cat, time);
  },
});

export default plugin;
