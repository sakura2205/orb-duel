// 开始页动态背景：低分辨率像素街景（夜空、两层楼群、擂台、观众）。
// 只依赖画布与时间，换成图片或视频时替换本模块即可，菜单与插画不受影响。

const HEIGHT = 180;
const MIN_WIDTH = 80;
const MAX_WIDTH = 480;
const HORIZON = 128;

const SKY = ['#0a1430', '#111d42', '#1d2650', '#352c58', '#5a3357', '#86404e', '#b4553f', '#d9763a'];
const CROWD_LIGHTS = ['#ffdb39', '#ff384d', '#35f6e4', '#f5f6fa'];

const FAR_CITY = { speed: 2, slot: 23, minHeight: 26, range: 34, wall: '#251f45', lit: '#c9824f', litRatio: 0.3 };
const NEAR_CITY = { speed: 6, slot: 37, minHeight: 34, range: 46, wall: '#10101f', lit: '#ffdb39', litRatio: 0.36 };

/** 由整数得到稳定的 [0, 1) 装饰值，同一栋楼每帧外观一致。 */
function hash(n) {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return v - Math.floor(v);
}

function rect(ctx, color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

/** 逐行填充的像素圆，避免抗锯齿破坏像素感。 */
function disc(ctx, color, cx, cy, r) {
  for (let dy = -r; dy <= r; dy++) {
    const half = Math.round(Math.sqrt(r * r - dy * dy));
    if (half > 0) rect(ctx, color, cx - half, cy + dy, half * 2, 1);
  }
}

function drawSky(ctx, width, time) {
  const band = HORIZON / SKY.length;
  SKY.forEach((color, i) => {
    const y = Math.round(i * band);
    rect(ctx, color, 0, y, width, Math.ceil(band) + 1);
    // 色带交界用棋盘抖动过渡。
    if (i > 0) for (let x = y % 2; x < width; x += 2) rect(ctx, SKY[i - 1], x, y, 1, 1);
  });
  for (let i = 0; i < 36; i++) {
    if (Math.sin(time * (0.6 + hash(i)) + i) < -0.4) continue;
    rect(ctx, '#d9dcf2', Math.floor(hash(i + 50) * width), Math.floor(hash(i + 90) * 52), 1, 1);
  }
  const moonX = Math.round(width * 0.78);
  disc(ctx, '#f3e3b4', moonX, 30, 13);
  disc(ctx, '#d8c18d', moonX - 4, 27, 3);
  disc(ctx, '#d8c18d', moonX + 5, 34, 2);
}

function drawCity(ctx, width, time, layer) {
  const offset = time * layer.speed;
  const first = Math.floor(offset / layer.slot);
  const count = Math.ceil(width / layer.slot) + 2;
  for (let i = first; i < first + count; i++) {
    const x = Math.floor(i * layer.slot - offset);
    const seed = i * 17 + layer.slot;
    const h = layer.minHeight + Math.floor(hash(seed) * layer.range);
    const w = layer.slot - Math.floor(hash(seed + 1) * 5);
    const top = HORIZON - h;
    rect(ctx, layer.wall, x, top, w, h);
    if (hash(seed + 2) > 0.55) rect(ctx, layer.wall, x + Math.floor(w / 2), top - 8, 1, 8);
    for (let row = 0; row < Math.floor((h - 6) / 6); row++) {
      for (let col = 0; col < Math.floor((w - 4) / 5); col++) {
        const id = seed * 31 + row * 7 + col;
        if (hash(id) > layer.litRatio) continue;
        // 少数窗户会随时间开关灯。
        if (hash(id + 3) > 0.9 && Math.sin(time * 1.3 + id) > 0) continue;
        rect(ctx, layer.lit, x + 3 + col * 5, top + 4 + row * 6, 2, 3);
      }
    }
  }
}

function drawSearchlights(ctx, width, time) {
  for (const [origin, phase] of [[0.16, 0], [0.84, 2.1]]) {
    const x = width * origin;
    const tip = x + Math.sin(time * 0.45 + phase) * width * 0.34;
    ctx.fillStyle = 'rgba(255, 233, 160, 0.1)';
    ctx.beginPath();
    ctx.moveTo(x, HORIZON);
    ctx.lineTo(tip - 16, 0);
    ctx.lineTo(tip + 16, 0);
    ctx.closePath();
    ctx.fill();
  }
}

function drawRing(ctx, width) {
  rect(ctx, '#0b0b12', 0, HORIZON, width, HEIGHT - HORIZON);
  rect(ctx, '#3a2430', 0, HORIZON + 6, width, 30);
  for (let y = HORIZON + 11; y < HORIZON + 36; y += 6) rect(ctx, '#2c1b27', 0, y, width, 1);
  rect(ctx, '#f5f6fa', 0, HORIZON + 4, width, 2);
  for (const [dy, color] of [[-13, '#ff384d'], [-7, '#f5f6fa'], [-1, '#ffdb39']]) {
    rect(ctx, color, 0, HORIZON + dy, width, 1);
  }
  for (const x of [Math.round(width * 0.06), Math.round(width * 0.94)]) {
    rect(ctx, '#d9763a', x - 2, HORIZON - 18, 4, 24);
    rect(ctx, '#ffdb39', x - 2, HORIZON - 20, 4, 3);
  }
}

function drawCrowd(ctx, width, time) {
  for (const [y, spacing, r, color] of [[164, 13, 6, '#15131f'], [176, 17, 8, '#07070c']]) {
    for (let i = 0; i * spacing < width + spacing; i++) {
      const seed = i * 13 + spacing;
      const x = Math.round(i * spacing + hash(seed) * 5);
      const hop = Math.round(Math.abs(Math.sin(time * (2.2 + hash(seed + 1) * 1.6) + seed)) * 4);
      disc(ctx, color, x, y - hop, r);
      if (hash(seed + 2) < 0.24) {
        const sway = Math.round(Math.sin(time * 4 + seed) * 3);
        const light = CROWD_LIGHTS[Math.floor(hash(seed + 3) * CROWD_LIGHTS.length)];
        rect(ctx, color, x + r - 2, y - hop - r - 4, 2, r + 4);
        rect(ctx, light, x + r - 2 + sway, y - hop - r - 9, 2, 6);
      }
    }
  }
}

export class TitleBackdrop {
  constructor(canvas) {
    this.canvas = canvas ?? null;
    this.ctx = canvas?.getContext?.('2d') ?? null;
  }

  /** 按显示比例选择低分辨率宽度，CSS 以 pixelated 放大。 */
  draw(time) {
    const { canvas, ctx } = this;
    if (!ctx || !canvas.clientWidth || !canvas.clientHeight) return;
    const ideal = Math.round((HEIGHT * canvas.clientWidth) / canvas.clientHeight);
    const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, ideal));
    if (canvas.width !== width || canvas.height !== HEIGHT) {
      canvas.width = width;
      canvas.height = HEIGHT;
    }
    drawSky(ctx, width, time);
    drawSearchlights(ctx, width, time);
    drawCity(ctx, width, time, FAR_CITY);
    drawCity(ctx, width, time, NEAR_CITY);
    drawRing(ctx, width);
    drawCrowd(ctx, width, time);
  }
}
