// 8 层确定性 Canvas 2D 渲染管线（L0–L7，零 DOM 读取、零 canvas.style 写入、零快照修改）。
import { BALL_RADIUS, TICK_HZ } from '../../config/constants.js';
import { TRAINING_DUMMY } from '../../config/catalog.js';
import { AIRBORNE_TICKS, BOSS_UNIT_BY_KEY } from '../../config/bosses.js';
import { TRAIL_LENGTH } from '../../config/balance.js';
import { resolveArena } from '../../config/custom-map.js';
import { TEAM_BY_KEY } from '../../config/teams.js';
import { ROLE_PALETTE, getRolePalette, getSeatPalettes } from '../design/palette.js';
import { DEFAULT_VISUAL_FLAGS } from '../design/visual-flags.js';
import { winnerName } from '../design/winner.js';
import { RoleVisualRegistry } from '../roles/index.js';
import { recolorSprites, withRecolor } from './recolor.js';
import { ITEM_COLORS, drawPickup } from './pickups.js';
import { drawLavaBombs, drawLavaGround } from './lava.js';
import { drawClash, squashBody } from './clash.js';
import { SpriteCache } from './sprites.js';
import { clipToOutline, drawOutline, drawTerrain } from './terrain.js';
import {
  TAU,
  circle,
  ring,
  line,
  linePt,
  poly,
  label,
  drawCrystal,
  drawHeart,
  drawDie,
} from './primitives.js';

const L3A_DEPLOYABLE_ROLES = new Set(['builder', 'split', 'mirror', 'hive', 'mimic']);
const GOLD = '#ffdb39';
const BLUE = '#56caff';
const YELLOW = '#ffe435';
const PINK = '#ff78be';
const CYAN = '#35f6e4';
const SPARK_TOTAL_TICKS = 420;
const SPARK_HOT_TICKS = 240;
const CHARM_LIFE_TICKS = 300;
const OVERHEAD_FLIP_Y = 76;
const TEAM_RING_RADIUS = BALL_RADIUS + 6;
const AIRBORNE_HOP = 70;

function resolveTargetAngle(ball, aliveBalls) {
  let target = null;
  const grappleId = ball.status?.grappleTargetId ?? ball.status?.grappledById;
  if (grappleId != null) {
    target = aliveBalls.find((b) => b.id === grappleId) ?? null;
  }
  if (!target) {
    let bestDist = Infinity;
    for (const other of aliveBalls) {
      if (other.id === ball.id) continue;
      if (other.factionId === ball.factionId && aliveBalls.some((b) => b.factionId !== ball.factionId)) {
        continue;
      }
      const d = Math.hypot(other.x - ball.x, other.y - ball.y);
      if (d < bestDist) {
        bestDist = d;
        target = other;
      }
    }
  }
  return target ? Math.atan2(target.y - ball.y, target.x - ball.x) : (ball.facingAngle ?? 0);
}

/** 演示木桩：白球上显示剩余生命，下方血条用红色标出已扣掉的部分。 */
function drawTrainingDummy(ctx, ball) {
  const r = ball.radius || BALL_RADIUS;
  circle(ctx, 0, 0, r, TRAINING_DUMMY.color);
  label(ctx, String(Math.round(ball.hp)), 0, 1, '#111216', 21);

  const width = r * 2;
  const left = Math.max(0, Math.min(1, ball.hp / ball.maxHp)) * width;
  ctx.fillStyle = '#ff384d';
  ctx.fillRect(-r, r + 6, width, 5);
  ctx.fillStyle = '#63ed91';
  ctx.fillRect(-r, r + 6, left, 5);
}

/** 被震飞的球抬离地面，原处留下影子；返回抬起的高度。 */
function liftAirborne(ctx, ball) {
  const left = ball.status?.airborneTicks ?? 0;
  if (!left) return 0;
  const height = Math.sin((Math.PI * left) / AIRBORNE_TICKS);
  ctx.save();
  ctx.globalAlpha = 0.4 - 0.2 * height;
  circle(ctx, ball.x, ball.y, ball.radius * (1 - 0.3 * height), '#000000');
  ctx.restore();
  return AIRBORNE_HOP * height;
}

function drawClampedOverheadStack(ctx, ball, snapshot, vfx, time) {
  const st = ball.status ?? {};
  const flipDown = ball.y < OVERHEAD_FLIP_Y;
  const dir = flipDown ? 1 : -1;
  let offset = ball.radius + 18;

  const allocY = (step = 24) => {
    const y = ball.y + dir * offset;
    offset += step;
    return Math.max(16, Math.min(snapshot.height - 16, y));
  };

  // 1. 霜法师寒气层数（3 枚菱形冰晶）
  if (st.chillStacks > 0) {
    const y = allocY(22);
    for (let i = 0; i < 3; i++) {
      drawCrystal(ctx, ball.x + (i - 1) * 13, y, 8, i < st.chillStacks ? BLUE : '#304661');
    }
  }

  // 2. 魅惑头顶跳动红心
  if (st.charmedTicks > 0) {
    const y = allocY(26);
    drawHeart(ctx, ball.x, y, 13 + 2 * Math.sin(10 * time), PINK);
  }

  // 3. 雷鸣者电火花倒计时胶囊
  if (st.sparkTicks > 0) {
    const y = allocY(28);
    const hot = st.sparkTicks <= SPARK_HOT_TICKS;
    const x = Math.max(49, Math.min(snapshot.width - 49, ball.x));
    ctx.save();
    ctx.fillStyle = '#191604';
    ctx.fillRect(x - 47, y - 12, 94, 25);
    label(
      ctx,
      `${hot ? '触墙爆 ' : '带电 '}${(st.sparkTicks / TICK_HZ).toFixed(1)}`,
      x,
      y,
      YELLOW,
      16,
    );
    ctx.restore();
  }

  // 4. 赌徒掷骰和状态图标共用翻折及限位逻辑。
  const roll = vfx?.diceRolls?.get?.(ball.id);
  const remaining = ball.telemetry?.rollTicksRemaining;
  const face = roll?.face ?? (remaining > 470 && remaining <= 600 ? ball.telemetry?.face : null);
  if (face >= 1 && face <= 6) drawDie(ctx, ball.x, allocY(28), face, 16);
}

export class ArenaRenderer {
  constructor({
    canvas = null,
    ctx = null,
    registry = RoleVisualRegistry,
    palette = ROLE_PALETTE,
    visualFlags = DEFAULT_VISUAL_FLAGS,
    sprites,
  } = {}) {
    this.canvas = canvas;
    this.ctx = ctx ?? canvas?.getContext?.('2d') ?? null;
    this.registry = registry;
    this.palette = palette;
    this.visualFlags = visualFlags;
    this.sprites = sprites ?? new SpriteCache();
  }

  draw(snapshot, vfxStore = null, { motionEnabled = true } = {}) {
    const ctx = this.ctx;
    if (!ctx || !snapshot) return;

    const width = snapshot.width || 1000;
    const height = snapshot.height || 520;
    const time = vfxStore?.viewTime ?? snapshot.elapsed ?? 0;
    const balls = Array.isArray(snapshot.balls) ? snapshot.balls : [];
    const aliveBalls = balls.filter((b) => b.alive && b.hp > 0);
    const ballsById = new Map();
    const roleCounts = new Map();
    const seatPalettes = getSeatPalettes(balls.map((b) => b.roleKey));
    const paletteById = new Map(balls.map((b, i) => [b.id, seatPalettes[i]]));
    for (const b of balls) {
      ballsById.set(b.id, b);
      roleCounts.set(b.roleKey, (roleCounts.get(b.roleKey) ?? 0) + 1);
    }

    const makeFrame = (ball, extra = {}) => {
      const seatPalette = paletteById.get(ball.id);
      const rolePalette = seatPalette?.recolor ? seatPalette : (this.palette?.[ball.roleKey] ?? seatPalette);
      return {
        ball,
        snapshot,
        palette: this.palette,
        rolePalette,
        time,
        vfx: vfxStore,
        registry: this.registry,
        sprites: recolorSprites(this.sprites, rolePalette?.recolor),
        visualFlags: this.visualFlags,
        duplicateSeat: (roleCounts.get(ball.roleKey) ?? 0) > 1,
        ...extra,
      };
    };
    const paint = (plugin, hook, ball, extra) => {
      if (!plugin?.[hook]) return;
      const frame = makeFrame(ball, extra);
      withRecolor(ctx, frame.rolePalette?.recolor, () => plugin[hook](ctx, frame));
    };

    // ── L0: 背景清屏与画布内相机震屏（不改 DOM transform）─────────────────
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    const shake = vfxStore?.getShakeOffset?.(motionEnabled, snapshot.mode === 'paused') ?? {
      x: 0,
      y: 0,
    };
    if (shake.x || shake.y) {
      ctx.translate(shake.x, shake.y);
    }

    // ── L1: 地形、地面持续区域与预警标记 ────────────────────────────────
    // 非矩形场地：L1–L4 裁切在轮廓以内，状态与文字层不裁切。
    const { terrain, outline } = resolveArena(snapshot);
    ctx.save();
    clipToOutline(ctx, outline);
    drawTerrain(ctx, terrain, time);
    const lava = snapshot.entities?.lava ?? [];
    drawLavaGround(ctx, lava, snapshot.tick);
    drawOutline(ctx, outline);
    for (const ball of balls) {
      // 场景预置的场地物仍由原视觉插件绘制，木桩自身没有角色外观。
      if (ball.roleKey === TRAINING_DUMMY.key) {
        for (const [collection, key] of [['portals', 'portal'], ['thorns', 'garden'], ['wells', 'gravity']]) {
          if (snapshot.entities?.[collection]?.some((item) => item.ownerId === ball.id)) {
            this.registry?.get?.(key)?.drawUnderlay?.(ctx, makeFrame(ball, { layer: 'L1' }));
          }
        }
        continue;
      }
      // 已投出的落岩在施法者阵亡后仍会落地。
      if ((!ball.alive || ball.hp <= 0) && ball.roleKey !== 'rock') continue;
      paint(this.registry?.get?.(ball.roleKey), 'drawUnderlay', ball, { layer: 'L1' });
    }

    // ── L2: 24 点球体拖尾、击退速度线（在拖尾之上）、镜像对称虚线 ────────
    this.#drawTrailsAndMotion(ctx, aliveBalls, paletteById, snapshot, vfxStore, time);

    // ── L3a: 道具、实体召唤物与障碍（墙、子球、镜像分身、蜜蜂）──────────
    for (const pickup of snapshot.entities?.pickups ?? []) drawPickup(ctx, pickup, snapshot.tick);
    for (const ball of aliveBalls) {
      if (!L3A_DEPLOYABLE_ROLES.has(ball.roleKey)) continue;
      paint(this.registry?.get?.(ball.roleKey), 'drawEntity', ball, { layer: 'L3a' });
    }

    // ── L3b: 27 角色本体（普通球体 → topPassWhen 置顶球体如吸血鬼）────────
    const normalPass = [];
    const topPass = [];
    for (const ball of aliveBalls) {
      const plugin = this.registry?.get?.(ball.roleKey);
      if (plugin?.topPassWhen?.(ball)) topPass.push({ ball, plugin });
      else normalPass.push({ ball, plugin });
    }
    for (const list of [normalPass, topPass]) {
      for (const { ball, plugin } of list) {
        const effectivePlugin =
          ball.roleKey === 'mimic' && ball.telemetry?.copiedKey
            ? (this.registry?.get?.(ball.telemetry.copiedKey) ?? plugin)
            : plugin;
        const angle = effectivePlugin?.needsTargetAngle
          ? resolveTargetAngle(ball, aliveBalls)
          : (ball.facingAngle ?? 0);
        ctx.save();
        ctx.translate(ball.x, ball.y - liftAirborne(ctx, ball));
        if (motionEnabled) squashBody(ctx, vfxStore?.getBump?.(ball.id));
        if (ball.roleKey === TRAINING_DUMMY.key) {
          drawTrainingDummy(ctx, ball);
        } else if (plugin?.drawBody) {
          paint(plugin, 'drawBody', ball, { angle, layer: 'L3b' });
        } else {
          const rp = getRolePalette(ball.roleKey);
          circle(ctx, 0, 0, ball.radius || BALL_RADIUS, rp.bodyFill);
          label(ctx, String(Math.round(ball.hp)), 0, 1, rp.hpInk, 21);
        }
        ctx.restore();
      }
    }

    // 组队时给每颗球套一圈队伍颜色。
    for (const ball of aliveBalls) {
      const team = TEAM_BY_KEY[ball.factionId];
      if (team) ring(ctx, ball.x, ball.y, TEAM_RING_RADIUS, team.color, 2.5);
    }

    // ── L4: 空中投射物、近战弧光、主动技能与爆炸环 ──────────────────────
    for (const ball of balls) {
      const plugin = this.registry?.get?.(ball.roleKey);
      if (ball.roleKey === TRAINING_DUMMY.key && snapshot.entities?.shards?.some(
        (s) => s.ownerId === ball.id && s.kind === 'wisp')) {
        // 收藏演示中的来袭灵火是场景预置物，木桩没有施法或角色外观。
        this.registry?.get?.('ghost')?.drawEntity?.(ctx, makeFrame(ball, { layer: 'L4' }));
      }
      paint(plugin, 'drawEntity', ball, { layer: 'L4' });
      paint(plugin, 'drawForeground', ball, { layer: 'L4' });
    }
    drawLavaBombs(ctx, lava, snapshot.tick);
    this.#drawTransientL4Vfx(ctx, vfxStore, ballsById);
    ctx.restore();

    // ── L5: 控制状态、战术连线、护盾破盾与头顶防重叠槽位栈 ──────────────
    this.#drawStatusAndTethers(ctx, aliveBalls, balls, ballsById, snapshot, vfxStore, time);
    for (const ball of balls) {
      paint(this.registry?.get?.(ball.roleKey), 'drawOverlay', ball, { layer: 'L5' });
    }
    for (const ball of aliveBalls) {
      drawClampedOverheadStack(ctx, ball, snapshot, vfxStore, time);
    }

    // ── L6: 2.5px 深色描边浮动战斗数字与粒子池 ──────────────────────────
    this.#drawParticlesAndTexts(ctx, vfxStore);

    // ── L7: 全屏赌徒 JACKPOT 横幅与对局阶段遮罩 ─────────────────────────
    this.#drawOverlaysL7(ctx, snapshot, vfxStore, ballsById, outline);

    ctx.restore();
  }

  #drawTrailsAndMotion(ctx, aliveBalls, paletteById, snapshot, vfxStore, time) {
    // 24 点球体拖尾
    for (const ball of aliveBalls) {
      const st = ball.status ?? {};
      if (ball.roleKey === TRAINING_DUMMY.key || BOSS_UNIT_BY_KEY[ball.roleKey]) continue;
      if (ball.telemetry?.diveTicks > 0 || st.airborneTicks > 0) continue;
      if (st.grappleTargetId != null || st.grappledById != null || st.frozenTicks > 0) continue;
      const col = paletteById.get(ball.id).accent;
      const trail = vfxStore?.trails?.get?.(ball.id);
      const r = ball.radius || BALL_RADIUS;
      for (let i = 0; i < TRAIL_LENGTH; i++) {
        let px;
        let py;
        if (trail && i < trail.length) {
          px = trail[i][0];
          py = trail[i][1];
        } else if (!trail || trail.length === 0) {
          px = ball.x - (ball.vx || 0) * i * 0.012;
          py = ball.y - (ball.vy || 0) * i * 0.012;
        } else {
          break;
        }
        ctx.globalAlpha = 0.12 * (1 - i / TRAIL_LENGTH);
        circle(ctx, px, py, r * (1 - i / 28), col);
      }
      ctx.globalAlpha = 1;
    }

    // 击退速度线（位于拖尾之上）
    for (const ball of aliveBalls) {
      if (!(ball.status?.pushTicks > 0)) continue;
      ctx.save();
      ctx.translate(ball.x, ball.y);
      ctx.rotate(Math.atan2(ball.vy || 0, ball.vx || 1));
      ctx.lineCap = 'round';
      for (let k = -2; k <= 2; k++) {
        ctx.globalAlpha = 0.8;
        ctx.strokeStyle = k % 2 ? CYAN : '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-18, k * 12);
        ctx.lineTo(-65 - 14 * Math.sin(28 * time + k), k * 12);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 镜像对称虚线
    const mirrors = snapshot.entities?.mirrors;
    if (Array.isArray(mirrors) && mirrors.length > 0) {
      ctx.save();
      ctx.setLineDash([5, 12]);
      for (const m of mirrors) {
        const owner = aliveBalls.find((b) => b.id === m.ownerId);
        if (!owner) continue;
        linePt(ctx, owner, m, '#9de6ff77', 2);
      }
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  #drawTransientL4Vfx(ctx, vfxStore, ballsById) {
    if (!vfxStore) return;

    for (const clash of vfxStore.clashes ?? []) drawClash(ctx, clash);

    // 区域爆炸扩散环（area_blast）
    if (Array.isArray(vfxStore.rings) && vfxStore.rings.length > 0) {
      ctx.save();
      for (const r of vfxStore.rings) {
        const rem = Math.max(0, 1 - r.t / (r.duration || 0.4));
        ctx.globalAlpha = rem;
        ring(ctx, r.x, r.y, r.r * (1 - rem * 0.85), r.color || '#ffffff', 9);
      }
      ctx.restore();
    }

    // 镜像映照 / 赌徒偷血连线射线
    if (Array.isArray(vfxStore.rays) && vfxStore.rays.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      for (const ray of vfxStore.rays) {
        const a = ballsById.get(ray.fromId) ?? { x: ray.fromX, y: ray.fromY };
        const b = ballsById.get(ray.toId) ?? { x: ray.toX, y: ray.toY };
        const alpha = Math.max(0, 1 - ray.t / (ray.duration || 0.35));
        ctx.globalAlpha = alpha;
        linePt(ctx, a, b, ray.color || '#ffffff', 8);
        linePt(ctx, a, b, '#ffffff', 2);
      }
      ctx.restore();
    }

    // 实验视觉钩子（默认全关）：破盾反伤光束
    if (this.visualFlags?.shieldBreakBeam && Array.isArray(vfxStore.shieldBreakBeams)) {
      ctx.save();
      ctx.lineCap = 'round';
      for (const beam of vfxStore.shieldBreakBeams) {
        const alpha = Math.max(0, 1 - beam.t / (beam.duration || 0.28));
        ctx.globalAlpha = alpha;
        line(ctx, beam.fromX, beam.fromY, beam.toX, beam.toY, '#ff943a99', 10);
        line(ctx, beam.fromX, beam.fromY, beam.toX, beam.toY, '#fff3b8', 3);
      }
      ctx.restore();
    }

    // 实验视觉钩子（默认全关）：镜像换位残影
    if (this.visualFlags?.mirrorAfterimage && Array.isArray(vfxStore.mirrorAfterimages)) {
      ctx.save();
      for (const img of vfxStore.mirrorAfterimages) {
        const alpha = Math.max(0, 1 - img.t / (img.duration || 0.34));
        ctx.globalAlpha = alpha * 0.5;
        circle(ctx, img.x, img.y, BALL_RADIUS, '#a8f4ff');
        ring(ctx, img.x, img.y, BALL_RADIUS + (1 - alpha) * 14, '#d7f4ff', 2);
      }
      ctx.restore();
    }

    // 实验视觉钩子（默认全关）：无敌偏转火花
    if (this.visualFlags?.invulnerableSparks && Array.isArray(vfxStore.deflectSparks)) {
      ctx.save();
      for (const sp of vfxStore.deflectSparks) {
        const p = Math.min(1, sp.t / (sp.duration || 0.26));
        ctx.globalAlpha = 1 - p;
        ring(ctx, sp.x, sp.y, BALL_RADIUS + 8 + p * 26, '#ffe082', 3);
      }
      ctx.restore();
    }
  }

  #drawStatusAndTethers(ctx, aliveBalls, allBalls, ballsById, snapshot, vfxStore, time) {
    // 1. 通用附身状态覆盖层：冻结八边形与裂纹、药剂冰封晶环、减速环、魅惑牵线、电火花电环
    for (const ball of aliveBalls) {
      const st = ball.status ?? {};

      // 药剂冰封（独立于霜法师冻结）
      if (st.stasisTicks > 0) {
        ring(ctx, ball.x, ball.y, 36, '#83eeff', 7);
      }

      // 蜂蜜/镜像减速环
      if (st.slowTicks > 0) {
        ctx.save();
        ctx.setLineDash([4, 6]);
        ring(ctx, ball.x, ball.y, 34, '#ffcb6b99', 2);
        ctx.setLineDash([]);
        ctx.restore();
      }

      // 道具增益：疾速与强攻各占半圈旋转弧
      for (const [ticks, color, start] of [
        [st.hasteTicks, ITEM_COLORS.haste, 0],
        [st.powerTicks, ITEM_COLORS.power, Math.PI],
      ]) {
        if (!(ticks > 0)) continue;
        ctx.strokeStyle = color;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(ball.x, ball.y, 37, start + time * 5, start + time * 5 + 2.4);
        ctx.stroke();
      }

      // 霜法师冻结八边形外壳
      if (st.frozenTicks > 0) {
        ctx.save();
        ctx.translate(ball.x, ball.y);
        this.sprites?.drawGlow?.(ctx, 0, 0, 50, BLUE, 0.35);
        ctx.fillStyle = '#46caff52';
        ctx.strokeStyle = '#a9edff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const px = 40 * Math.cos((k * Math.PI) / 4);
          const py = 40 * Math.sin((k * Math.PI) / 4);
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.fill();
        for (let k = 0; k < 4; k++) {
          ctx.rotate(Math.PI / 2);
          poly(ctx, '#e2ffff99', 0, -39, 27, -27, 7, -18);
          if (st.frozenTicks < 65) {
            poly(ctx, '#ffffff', -2, -39, 2, -38, -5, -29, 2, -29, -6, -15, -3, -26, -9, -26);
          }
        }
        ctx.restore();
      }

      // 魅惑虚线牵引与飞心
      if (st.charmedTicks > 0 && st.charmedById != null) {
        const caster = ballsById.get(st.charmedById);
        if (caster && caster.alive) {
          const u = 1 - Math.min(1, st.charmedTicks / CHARM_LIFE_TICKS);
          ctx.save();
          ctx.strokeStyle = '#ff80c096';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 8]);
          ctx.lineDashOffset = -time * 45;
          ctx.beginPath();
          ctx.moveTo(caster.x, caster.y);
          ctx.lineTo(ball.x, ball.y);
          ctx.stroke();
          ctx.setLineDash([]);
          for (let k = 0; k < 3; k++) {
            const f = (u * 3 + k / 3) % 1;
            drawHeart(
              ctx,
              caster.x + (ball.x - caster.x) * f,
              caster.y + (ball.y - caster.y) * f - 10 * Math.sin(f * Math.PI),
              5 + 3 * Math.sin(f * Math.PI),
              PINK,
            );
          }
          ctx.restore();
        }
      }

      // 电火花锯齿电环与倒计时弧
      if (st.sparkTicks > 0) {
        const tail = Math.max(0, Math.min(1, st.sparkTicks / SPARK_TOTAL_TICKS));
        const hot = st.sparkTicks <= SPARK_HOT_TICKS;
        ctx.save();
        ctx.translate(ball.x, ball.y);
        ctx.lineJoin = 'round';
        this.sprites?.drawGlow?.(ctx, 0, 0, 52, '#ffb500', 0.3);
        ctx.lineWidth = 3;
        ctx.strokeStyle = hot ? '#ff9922' : YELLOW;
        ctx.beginPath();
        ctx.arc(0, 0, 47, -Math.PI / 2, -Math.PI / 2 + tail * TAU);
        ctx.stroke();
        ctx.beginPath();
        for (let i = 0; i <= 40; i++) {
          const a = (i * Math.PI) / 20 + time * 3;
          const r = 39 + 6 * Math.sin(i * 31.65 + Math.floor(time * 24) * 9);
          if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.strokeStyle = '#ffb300';
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.strokeStyle = '#fffdd6';
        ctx.lineWidth = 2;
        ctx.stroke();
        for (let i = 0; i < 3; i++) {
          ctx.save();
          ctx.rotate((i * TAU) / 3 + time * 2);
          ctx.translate(44, 0);
          poly(ctx, YELLOW, -3, -17, 10, -17, 2, -2, 11, -3, -7, 19, -2, 3, -10, 4);
          ctx.restore();
        }
        ctx.restore();
      }
    }

    // 2. 瞬时碎裂特效（frost 碎冰 / charm 心碎 / spark 引爆；shield 碎盾由 shield 插件绘制）
    if (Array.isArray(vfxStore?.shatters)) {
      for (const sh of vfxStore.shatters) {
        const f = Math.min(1, sh.t / (sh.duration || 0.45));
        if (f >= 1) continue;
        const anchor = ballsById.get(sh.ballId) ?? sh;
        if (sh.kind === 'frost') {
          ctx.save();
          ctx.translate(anchor.x, anchor.y);
          ctx.globalAlpha = 1 - f;
          for (let k = 0; k < 14; k++) {
            ctx.rotate(Math.PI / 7);
            ctx.save();
            ctx.translate(0, -32 - ((k % 3) + 2) * 16 * f);
            ctx.rotate(k + f * 4);
            drawCrystal(ctx, 0, 0, 5 + (k % 6), BLUE);
            ctx.restore();
          }
          ctx.restore();
        } else if (sh.kind === 'charm') {
          ctx.save();
          ctx.translate(anchor.x, anchor.y);
          ctx.globalAlpha = 1 - f;
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#ff95d4';
          ctx.beginPath();
          ctx.arc(0, 0, 28 + 55 * f, 0, TAU);
          ctx.stroke();
          for (let k = 0; k < 8; k++) {
            const d = (k * Math.PI) / 4 + 0.4 * f;
            const r = 31 + f * (55 + 14 * (k % 2));
            drawHeart(ctx, Math.cos(d) * r, Math.sin(d) * r, 10 - 5 * f, k % 2 ? PINK : '#ffb8e5');
          }
          ctx.restore();
        } else if (sh.kind === 'spark') {
          ctx.save();
          ctx.translate(anchor.x, anchor.y);
          ctx.globalAlpha = 1 - f;
          for (let j = 0; j < 14; j++) {
            ctx.rotate(Math.PI / 7);
            const r = 30 + f * 73;
            poly(ctx, YELLOW, r, -4, r + 32, 0, r, 4);
          }
          ctx.restore();
        }
      }
    }
  }

  #drawParticlesAndTexts(ctx, vfxStore) {
    if (!vfxStore) return;

    if (Array.isArray(vfxStore.particles) && vfxStore.particles.length > 0) {
      ctx.save();
      for (const p of vfxStore.particles) {
        if (p.life <= 0) continue;
        ctx.globalAlpha = Math.min(1, Math.max(0, p.life * 5));
        circle(ctx, p.x, p.y, p.size ?? 2.5, p.color || '#ffffff');
      }
      ctx.restore();
    }

    if (Array.isArray(vfxStore.texts) && vfxStore.texts.length > 0) {
      ctx.save();
      for (const t of vfxStore.texts) {
        const content = t.text ?? t.msg;
        if (t.life <= 0 || !content) continue;
        ctx.globalAlpha = Math.min(1, Math.max(0, t.life * 5));
        label(ctx, content, t.x, t.y, t.color || '#ffffff', 24, {
          strokeColor: '#08090d',
          strokeWidth: 2.5,
        });
      }
      ctx.restore();
    }
  }

  #drawOverlaysL7(ctx, snapshot, vfxStore, ballsById, outline) {
    const { width, height } = snapshot;
    // 1. 全屏赌徒 JACKPOT 横幅（从原 L2 提升至 L7）
    if (Array.isArray(vfxStore?.jackpots) && vfxStore.jackpots.length > 0) {
      for (const jp of vfxStore.jackpots) {
        const u = Math.min(1, jp.t / (jp.duration || 1.5));
        if (u >= 1) continue;
        ctx.save();
        clipToOutline(ctx, outline);
        ctx.fillStyle = '#ffbb0022';
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = Math.min(1, (1 - u) * 5);
        const size =
          Math.min(68, width / 9, height * 0.18) * (1 + 0.12 * Math.sin(u * 6 * Math.PI));
        const y = height * 0.22;
        label(ctx, 'JACKPOT', width / 2, y, '#ffb100', size, {
          strokeColor: '#5c2d00',
          strokeWidth: 3,
        });
        label(ctx, 'JACKPOT', width / 2, y - 3, '#fff6b0', size);
        const caster = ballsById.get(jp.ballId);
        if (caster && caster.alive) {
          ring(ctx, caster.x, caster.y, 47 + 6 * Math.sin(u * 6 * Math.PI), '#ffe16e', 3);
        }
        for (let i = 0; i < 3; i++) {
          drawDie(ctx, width / 2 + (i - 1) * 26, y + size * 0.78, jp.face ?? 6, 10);
        }
        ctx.restore();
      }
    }

    // 2. 准备态倾斜 VS 水印
    if (snapshot.mode === 'ready') {
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.transform(1, 0, -0.22, 1, 0, 0);
      label(ctx, 'VS', 0, 0, '#363638', Math.min(width * 0.12, 76));
      ctx.restore();
      return;
    }

    // 3. 暂停 / 终局遮罩（终局延迟 FINISH_DELAY_SEC 结束后显示）
    const finishReady = !vfxStore || vfxStore.finishTimer <= 0;
    if (snapshot.mode === 'paused' || (snapshot.mode === 'ended' && finishReady)) {
      ctx.save();
      ctx.fillStyle = '#000a';
      ctx.fillRect(0, 0, width, height);
      let banner = '已暂停';
      if (snapshot.mode === 'ended') {
        const name = winnerName(snapshot);
        banner = name ? `${name} 获胜` : '平局';
      }
      label(ctx, banner, width / 2, height / 2, GOLD, Math.min(width * 0.09, 48));
      ctx.restore();
    }
  }
}
