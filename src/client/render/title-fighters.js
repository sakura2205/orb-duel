// 开始页插画：两名随机角色左右对峙，每隔几秒换一对。
// 角色直接复用各自的视觉插件，换成手绘图片时替换本模块即可。
import { ROLE_BY_KEY } from '../../config/catalog.js';
import { drawPortrait, PORTRAIT_SIZE } from './portraits.js';

const PAIR_SECONDS = 6;
const ENTER_SECONDS = 0.55;
const MAX_DPR = 2;
const RAY_COUNT = 18;

const easeOut = (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

/** 横屏分列两侧，竖屏并排放在标题与菜单之间。 */
function layout(width, height) {
  if (width > height) {
    const size = Math.min(height * 0.62, width * 0.32);
    return { size, y: height * 0.52, xs: [width * 0.18, width * 0.82] };
  }
  const size = Math.min(width * 0.46, height * 0.26);
  return { size, y: height * 0.37, xs: [width * 0.27, width * 0.73] };
}

function drawBurst(ctx, size, color, time) {
  ctx.save();
  ctx.rotate(time * 0.08);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.34;
  ctx.beginPath();
  for (let i = 0; i < RAY_COUNT; i++) {
    const a = (i / RAY_COUNT) * Math.PI * 2;
    const r = size * (i % 2 ? 0.62 : 0.5);
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a - 0.085) * r, Math.sin(a - 0.085) * r);
    ctx.lineTo(Math.cos(a + 0.085) * r, Math.sin(a + 0.085) * r);
    ctx.closePath();
  }
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#090909';
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(3, size * 0.014);
  ctx.stroke();
}

function drawNameplate(ctx, size, name, color) {
  const w = size * 0.62;
  const h = size * 0.14;
  const skew = h * 0.3;
  ctx.save();
  ctx.translate(0, size * 0.45);
  ctx.beginPath();
  ctx.moveTo(-w / 2 + skew, -h / 2);
  ctx.lineTo(w / 2 + skew, -h / 2);
  ctx.lineTo(w / 2 - skew, h / 2);
  ctx.lineTo(-w / 2 - skew, h / 2);
  ctx.closePath();
  ctx.fillStyle = '#090909';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, size * 0.01);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = `italic 900 ${Math.round(h * 0.62)}px "Microsoft YaHei", "PingFang SC", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 0, h * 0.04);
  ctx.restore();
}

export class TitleFighters {
  constructor({ canvas, registry, palette, sprites, pickPair }) {
    this.canvas = canvas ?? null;
    this.ctx = canvas?.getContext?.('2d') ?? null;
    this.registry = registry;
    this.palette = palette;
    this.sprites = sprites;
    this.pickPair = pickPair;
    this.round = -1;
    this.pair = [];
  }

  draw(time) {
    const { canvas, ctx } = this;
    if (!ctx || !canvas.clientWidth || !canvas.clientHeight) return;
    const round = Math.floor(time / PAIR_SECONDS);
    if (round !== this.round) {
      this.round = round;
      this.pair = this.pickPair();
    }

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const dpr = Math.min(MAX_DPR, Math.max(1, Number(globalThis.devicePixelRatio) || 1));
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const { size, y, xs } = layout(width, height);
    // 首帧直接就位，之后每次换人从两侧滑入。
    const enter = round === 0 ? 1 : easeOut((time - round * PAIR_SECONDS) / ENTER_SECONDS);
    this.pair.forEach((roleKey, side) => {
      const outward = side === 0 ? -1 : 1;
      const x = xs[side] + outward * (1 - enter) * size * 1.4;
      this.#drawFighter(roleKey, { x, y, size, side, time });
    });
  }

  #drawFighter(roleKey, { x, y, size, side, time }) {
    const { ctx } = this;
    const color = this.palette[roleKey].uiText;
    ctx.save();
    ctx.translate(x, y);
    drawBurst(ctx, size, color, side === 0 ? time : -time);

    const bob = Math.sin(time * 2.4 + side * Math.PI) * size * 0.015;
    const scale = (size * 0.8) / PORTRAIT_SIZE;
    ctx.save();
    ctx.translate(-size * 0.4, -size * 0.4 + bob);
    ctx.scale(scale, scale);
    drawPortrait(ctx, {
      roleKey,
      registry: this.registry,
      palette: this.palette,
      sprites: this.sprites,
      time,
    });
    ctx.restore();

    drawNameplate(ctx, size, ROLE_BY_KEY[roleKey].name, color);
    ctx.restore();
  }
}
