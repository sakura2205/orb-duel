// 潮汐（tide）引擎插件：换向浪潮与踏浪。
// 等价基线 src/skills/expansion/tide.js：每 480 tick 换向施法（首次必为涨潮 flow = 1，
// 浪自左缘出发；退潮 flow = -1 自右缘出发），浪每 tick 推进场地宽 / 210；浪头带 26 像素
// 内的全部存活球（含友军与潮汐自身）登记踏浪 surfUntil = tick + 120（引擎级字段，移动链
// ×1.55），首个敌人受 9 伤，后续受 4 伤（impact 通道）并按 (vx + flow×440) 偏转重定向为基准速度。
// 浪状态（flow/wave/hits）基线为 per-kit（每球独立一份），归属 roleState；同一波内每球
// 至多命中一次（hits 表按球 id 记录，换向时清空）。事件 tide_wave 于换向施法时发射，
// direction 与 telemetry.flow 同源（1 = 涨潮左→右 / -1 = 退潮右→左）。
import { BASE_SPEED } from '../../config/constants.js';

const TIDE_FLIP_TICKS = 480;
const TIDE_WAVE_DAMAGE = 9;
const SECONDARY_WAVE_DAMAGE = 4;
const TIDE_WAVE_CROSS_TICKS = 210;
const TIDE_WAVE_BAND = 26;
const TIDE_PUSH_OFFSET = 440;
const SURF_TICKS = 120;

export const tidePlugin = {
  roleKey: 'tide',
  initRoleState() {
    // flow 0 = 尚未换向（首次施法后恒为 ±1，与 tide_wave.direction 口径一致）
    return { age: 0, lastAt: -1, flow: 0, wave: null, hits: {} };
  },
  onTick(ball, ctx) {
    const { state } = ctx;
    const tick = state.tick;
    const rs = ball.roleState;
    // 换向施法（被咬合/冻结时冷却暂停，等价基线 ready）
    if (ctx.ready(ball, TIDE_FLIP_TICKS)) {
      rs.flow = rs.flow === 1 ? -1 : 1;
      rs.wave = rs.flow === 1 ? 0 : state.width;
      rs.hits = {};
      ctx.cast(ball);
      ctx.emit('tide_wave', {
        ballId: ball.id,
        direction: rs.flow,
        damage: TIDE_WAVE_DAMAGE,
      });
    }
    if (rs.wave == null) return;
    // 浪推进（施法 tick 即推进一次，等价基线 wave += flow * W / 210）
    rs.wave += (rs.flow * state.width) / TIDE_WAVE_CROSS_TICKS;
    for (const t of state.balls) {
      if (!t.alive || t.hp <= 0 || rs.hits[t.id] || (t.x - rs.wave) * rs.flow > TIDE_WAVE_BAND) continue;
      const secondary = Object.keys(rs.hits).some((id) => Number(id) !== ball.id);
      rs.hits[t.id] = true;
      if (t !== ball) {
        ctx.hit(ball, t, secondary ? SECONDARY_WAVE_DAMAGE : TIDE_WAVE_DAMAGE, { kind: 'tide_wave' });
        // 浪头推动：朝 (vx + flow×440, vy) 方向重定向为基准速度（等价基线偏转式）
        const angle = Math.atan2(t.vy, t.vx + rs.flow * TIDE_PUSH_OFFSET);
        t.vx = BASE_SPEED * Math.cos(angle);
        t.vy = BASE_SPEED * Math.sin(angle);
      }
      t.surfUntil = tick + SURF_TICKS;
    }
    if (rs.wave < 0 || rs.wave > state.width) rs.wave = null;
  },
  onWallBounce() {
    return 0;
  },
  onBallCollision() {},
  onBeforeDamage() {},
  onAfterDamage() {},
  onEliminated() {},
  getTelemetry(ball) {
    return {
      kind: 'tide',
      flow: ball.roleState.flow,
      tideTicksRemaining: Math.max(0, TIDE_FLIP_TICKS - (ball.roleState.age ?? 0)),
    };
  },
  tickOrder: 180,
};
