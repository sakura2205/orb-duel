import { chime } from '../audio/voices.js';
import { ROLE_PALETTE } from '../design/palette.js';
import { circle, poly } from '../render/primitives.js';
import { drawOrbHp, drawOrbShell } from '../render/orb-base.js';
import { BALL_RADIUS } from '../../config/constants.js';

const ROLE_KEY = 'sword';
const GOLD = '#ffdb39';
const WEAPONS = Object.freeze(['小刀', '菜刀', '太刀', '光剑']);
const SWING_RADII = Object.freeze([87, 108, 169, 220]);

function deriveTier(stacks) {
  if (stacks >= 15) return 3;
  if (stacks >= 10) return 2;
  if (stacks >= 5) return 1;
  return 0;
}

function findActiveSwing(vfx, ballId) {
  const swings = vfx?.swings;
  if (!Array.isArray(swings)) return null;
  let latest = null;
  for (let i = swings.length - 1; i >= 0; i--) {
    const s = swings[i];
    if (!s || (s.ballId ?? s.ownerId) !== ballId) continue;
    const t = s.t ?? s.age ?? 0;
    if (t >= 0 && t < 0.25) {
      latest = s;
      break;
    }
  }
  return latest;
}

export const plugin = Object.freeze({
  roleKey: ROLE_KEY,
  palette: ROLE_PALETTE[ROLE_KEY],
  portrait: Object.freeze({ scale: 2.48, offsetX: 110, offsetY: 186 }),
  needsTargetAngle: true,
  audioProfile: Object.freeze({
    bounce: Object.freeze([
      Object.freeze({
        from: 540,
        to: 556.2,
        len: 0.17,
        vol: 0.08,
        type: 'sine',
        stackScaleFrom: 90,
        stackScaleTo: 92.7,
        stackCap: 8,
      }),
      Object.freeze({
        from: 1296,
        to: 1242,
        len: 0.1,
        vol: 0.028,
        type: 'sine',
        stackScaleFrom: 216,
        stackScaleTo: 207,
        stackCap: 8,
      }),
    ]),
    skills: Object.freeze({
      sword_tier_up: Object.freeze([
        ...chime([1080, 1440, 1920], { step: 0.06, len: 0.2, vol: 0.07, type: 'triangle' }),
      ]),
    }),
  }),

  formatTelemetry(telemetry) {
    const stacks = Number.isFinite(telemetry?.stacks) ? Math.max(0, Math.trunc(telemetry.stacks)) : 0;
    const tier = Number.isFinite(telemetry?.tier)
      ? Math.max(0, Math.min(3, Math.trunc(telemetry.tier)))
      : deriveTier(stacks);
    const attack = Number.isFinite(telemetry?.attack)
      ? Math.trunc(telemetry.attack)
      : 1 + 4 * stacks + Math.floor(stacks / 4);
    return `${WEAPONS[tier] ?? '小刀'} ${stacks}层 · 攻击 ${attack}`;
  },

  formatDemoBadge(telemetry) {
    const stacks = Number.isFinite(telemetry?.stacks) ? Math.max(0, Math.trunc(telemetry.stacks)) : 0;
    return `${stacks} 层`;
  },

  drawBody(ctx, frame) {
    const ball = frame?.ball ?? {};
    const angle = Number.isFinite(frame?.angle) ? frame.angle : (ball.facingAngle ?? 0);

    drawOrbShell(ctx, frame);
    drawOrbHp(ctx, frame);

    const swing = findActiveSwing(frame?.vfx, ball.id);
    const rawStacks = swing
      ? (swing.stacks ?? swing.n ?? ball.telemetry?.stacks ?? 0)
      : (ball.telemetry?.stacks ?? ball.roleState?.stacks ?? 0);
    const stacks = Number.isFinite(rawStacks) ? Math.max(0, rawStacks) : 0;
    const rawLevel = swing
      ? (swing.tier ?? swing.level ?? deriveTier(stacks))
      : (ball.telemetry?.tier ?? deriveTier(stacks));
    const level = Number.isFinite(rawLevel) ? Math.max(0, Math.min(3, Math.trunc(rawLevel))) : 0;

    ctx.save();
    ctx.rotate(swing && Number.isFinite(swing.angle) ? swing.angle : angle);
    if (swing) {
      const p = Math.max(0, Math.min(1, (swing.t ?? swing.age ?? 0) / 0.25));
      if (level === 1) {
        ctx.rotate(-1.27 + 2.65 * Math.min(1, p / 0.9));
        const retract = Math.min(1, (1 - p) / 0.17);
        ctx.scale(retract, retract);
      } else {
        ctx.rotate(p < 0.73 ? -1.27 + 3.63 * p : 1.38 - 7.37 * (p - 0.73));
      }
    } else {
      ctx.rotate(-0.61);
    }

    ctx.translate(20, 0);
    ctx.scale(1 + Math.min(16, stacks) * 0.046, 1 + Math.min(16, stacks) * 0.028);

    if (level === 3) {
      ctx.fillStyle = '#58718e';
      ctx.fillRect(0, -4, 24, 8);
      ctx.fillStyle = '#c3eafa';
      for (let x = 2; x < 20; x += 5) ctx.fillRect(x, -5, 2, 10);
      ctx.fillRect(20, -7, 6, 14);
      ctx.lineCap = 'round';
      for (const [width, color] of [
        [22, '#00cfff28'],
        [14, '#006dff80'],
        [9, '#00eaff'],
        [4, '#ffffff'],
      ]) {
        ctx.beginPath();
        ctx.moveTo(27, 0);
        ctx.lineTo(127, 0);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
      }
    } else {
      poly(ctx, '#995526', 0, -4, 22, -4, 22, 4, 0, 4);
      for (let k = 3; k < 19; k += 5) {
        poly(ctx, GOLD, k, -4, k + 2, -4, k + 1, 4, k - 1, 4);
      }
      poly(ctx, GOLD, 18, -10, 23, -10, 23, 10, 18, 10);
      if (level === 2) {
        poly(ctx, '#fff', 23, -5, 85, -7, 111, -14, 99, -5, 81, 1, 23, 5);
        poly(ctx, '#92abc4', 23, -5, 85, -7, 106, -12, 80, -3, 23, 1);
      } else if (level === 1) {
        poly(ctx, '#8293a8', 23, -6, 67, -6, 67, 15, 61, 21, 23, 19);
        poly(ctx, '#c0d1e1', 23, -3, 65, -3, 65, 12, 60, 16, 23, 14);
        poly(ctx, '#fff', 23, 13, 61, 15, 67, 11, 67, 16, 61, 21, 23, 19);
        circle(ctx, 60, 1, 2.8, '#202733');
      } else {
        poly(ctx, '#fff', 23, -7, 64, -7, 52, 4, 43, 7, 23, 7);
        poly(ctx, '#9fbbd0', 23, -7, 64, -7, 45, 1, 23, 1);
      }
    }
    ctx.restore();
  },

  drawForeground(ctx, frame) {
    const ball = frame?.ball;
    const swings = frame?.vfx?.swings;
    if (!ball || !Array.isArray(swings) || swings.length === 0) return;

    for (const s of swings) {
      if (!s || (s.ballId ?? s.ownerId) !== ball.id) continue;
      const t = s.t ?? s.age ?? 0;
      const duration = s.duration ?? 0.36;
      if (t < 0 || t >= duration) continue;
      const k = Math.min(1, t / duration);
      const end = -1.27 + 2.65 * Math.min(1, k * 1.6);
      const level = Math.max(0, Math.min(3, Math.trunc(s.tier ?? s.level ?? 0)));
      const r = SWING_RADII[level] ?? 87;
      const colors = level === 3 ? ['#fff', '#51faff', '#197bff'] : ['#fffbe2', GOLD, '#ff9624'];

      ctx.save();
      ctx.translate(s.x ?? ball.x ?? 0, s.y ?? ball.y ?? 0);
      ctx.rotate(s.angle ?? 0);
      ctx.globalAlpha = (1 - k) ** 0.65;
      ctx.shadowBlur = 14;
      ctx.shadowColor = level === 3 ? '#00dfff' : GOLD;

      for (let i = 0; i < 3; i++) {
        const radius = r - 10 * i;
        ctx.fillStyle = colors[i];
        ctx.beginPath();
        for (let j = 0; j <= 36; j++) {
          const u = j / 36;
          const d = end - u * Math.min(2.55, end + 1.36);
          const w = radius - 17 * u;
          if (j === 0) ctx.moveTo(w * Math.cos(d), w * Math.sin(d));
          else ctx.lineTo(w * Math.cos(d), w * Math.sin(d));
        }
        for (let j = 36; j >= 0; j--) {
          const u = j / 36;
          const d = end - u * Math.min(2.55, end + 1.36);
          const w = radius - 17 * u - (9 - i * 3) * Math.sin(Math.PI * u);
          ctx.lineTo(w * Math.cos(d), w * Math.sin(d));
        }
        ctx.closePath();
        ctx.fill();
      }

      ctx.translate(BALL_RADIUS, 0);
      ctx.rotate(-0.88);
      ctx.scale(1 - k, 1 - k);
      poly(ctx, '#fff', -58, 0, -4, -3, 0, -22, 4, -3, 58, 0, 4, 3, 0, 22, -4, 3);
      ctx.restore();
    }
  },
});

export default plugin;
