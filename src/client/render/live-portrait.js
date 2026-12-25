// 动态立绘：角色画成贴图后铺在网格上，用 WebGL 逐顶点变形，做出呼吸、转头、摇摆与点击反应。
import { circle, line } from './primitives.js';
import { drawPortrait, PORTRAIT_SIZE } from './portraits.js';

const TEXTURE_SIZE = 640;
/** 角色在贴图里缩小一圈，四周留出变形时的活动空间。 */
const FIGURE_SCALE = 0.84;
const GRID = 24;
const GAZE_HOLD_SECONDS = 2.5;
const BLINK_SECONDS = 0.16;
const JOY_SECONDS = 0.9;

const VERTEX_SHADER = `
attribute vec2 a_pos;
uniform float u_breath;
uniform float u_sway;
uniform float u_squash;
uniform float u_hop;
uniform vec2 u_look;
uniform vec2 u_lag;
varying vec2 v_uv;
const float BALL = 0.46;
void main() {
  v_uv = vec2(a_pos.x, -a_pos.y) * 0.5 + 0.5;
  float r = length(a_pos) / BALL;
  float height = (a_pos.y + 1.0) * 0.5;
  vec2 p = a_pos;
  // 球面随视线转动，中央移动最多；球外的武器与配饰反向错开并慢半拍。
  p += u_look * 0.085 * sqrt(max(0.0, 1.0 - r * r));
  p -= u_lag * 0.05 * smoothstep(0.85, 1.9, r);
  p.x += (u_sway + u_lag.x * 0.03) * height * height;
  p.y += u_breath * 0.022 * height;
  p.x *= 1.0 - u_breath * 0.008 + u_squash * 0.12;
  p.y = (p.y + 0.6) * (1.0 - u_squash * 0.16) - 0.6 + u_hop;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `
precision mediump float;
uniform sampler2D u_texture;
varying vec2 v_uv;
void main() { gl_FragColor = texture2D(u_texture, v_uv); }`;

const UNIFORMS = ['breath', 'sway', 'squash', 'hop', 'look', 'lag'];

function gridVertices() {
  const at = (i) => (i / GRID) * 2 - 1;
  const vertices = [];
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const [l, r, b, t] = [at(x), at(x + 1), at(y), at(y + 1)];
      vertices.push(l, b, r, b, l, t, l, t, r, b, r, t);
    }
  }
  return new Float32Array(vertices);
}

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

/** 建立网格与着色器；返回 null 表示环境不支持 WebGL。 */
function createMesh(canvas) {
  const gl = canvas?.getContext?.('webgl', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl?.createProgram) return null;
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, gridVertices(), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'a_pos'), 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const locations = Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, `u_${name}`)]));
  return { gl, locations };
}

/** 眼睛与嘴。画在生命数字的位置，颜色沿用数字颜色；坐标系为球体局部坐标。 */
function drawFace(ctx, ink, { lookX, lookY, openness, joy }) {
  const x = lookX * 3.5;
  const y = lookY * 2.5 - 1;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const side of [-1, 1]) {
    const eyeX = x + side * 7.5;
    if (joy > 0) {
      line(ctx, eyeX - 3.4, y + 1.6, eyeX, y - 2.6, ink, 2.4);
      line(ctx, eyeX, y - 2.6, eyeX + 3.4, y + 1.6, ink, 2.4);
      continue;
    }
    ctx.save();
    ctx.translate(eyeX, y);
    ctx.scale(1, Math.max(0.12, openness));
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.ellipse(0, 0, 3.3, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();
    circle(ctx, 1.1 + lookX * 0.8, -1.8, 1.25, ink === '#ffffff' ? '#111216' : '#ffffff');
    ctx.restore();
  }
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  if (joy > 0) {
    ctx.arc(x, y + 6.5, 4, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.arc(x, y + 6.5, 2.8, 0.2 * Math.PI, 0.8 * Math.PI);
    ctx.stroke();
  }
  ctx.restore();
}

/** 向目标值弹性靠拢的数值，用来做惯性摆动。 */
class Spring {
  constructor(stiffness, damping) {
    this.stiffness = stiffness;
    this.damping = damping;
    this.value = 0;
    this.velocity = 0;
  }

  step(target, dt) {
    this.velocity += ((target - this.value) * this.stiffness - this.velocity * this.damping) * dt;
    this.value += this.velocity * dt;
    return this.value;
  }
}

export class LivePortrait {
  constructor({ root, registry, palette, sprites }) {
    this.root = root;
    this.registry = registry;
    this.palette = palette;
    // 光晕由样式表画在立绘背后，不跟着网格变形。
    this.sprites = Object.assign(Object.create(sprites), { drawGlow() {} });
    this.still = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    this.canvas = null;
    this.mesh = null;
    this.figure = null;
    this.roleKey = null;
    this.time = 0;
    this.lastNow = null;
    this.pointer = null;
    this.pointerAge = Infinity;
    this.nextBlink = 1.5;
    this.joy = 0;
    this.onPointerMove = (e) => this.#trackPointer(e);
  }

  /** 把立绘放进容器，替换其中的静态头像；不支持 WebGL 时保留静态头像。 */
  mount(host, roleKey) {
    if (!host?.replaceChildren || !this.#ensureSurface()) return;
    if (this.roleKey == null) this.root.addEventListener('pointermove', this.onPointerMove);
    const changed = roleKey !== this.roleKey;
    this.roleKey = roleKey;
    this.lastNow = null;
    host.replaceChildren(this.canvas);
    if (changed) this.squash.velocity = this.still ? 0 : 9;
    this.#draw();
  }

  unmount() {
    if (this.roleKey == null) return;
    this.roleKey = null;
    this.root.removeEventListener('pointermove', this.onPointerMove);
  }

  tick(now) {
    if (this.roleKey == null || this.still) return;
    const dt = this.lastNow == null ? 0 : Math.min(0.05, Math.max(0, (now - this.lastNow) / 1000));
    this.lastNow = now;
    this.time += dt;
    this.pointerAge += dt;
    this.joy = Math.max(0, this.joy - dt);
    if (this.time > this.nextBlink + BLINK_SECONDS) this.nextBlink = this.time + 1.4 + Math.random() * 3.2;

    const [targetX, targetY] = this.#gazeTarget();
    this.lookX.step(targetX, dt);
    this.lookY.step(targetY, dt);
    this.lagX.step(this.lookX.value, dt);
    this.lagY.step(this.lookY.value, dt);
    this.squash.step(0, dt);
    this.#draw();
  }

  #ensureSurface() {
    if (this.mesh) return true;
    if (this.canvas) return false;
    const createCanvas = () => {
      const canvas = this.root.createElement('canvas');
      canvas.width = TEXTURE_SIZE;
      canvas.height = TEXTURE_SIZE;
      return canvas;
    };
    this.canvas = createCanvas();
    this.canvas.className = 'art live';
    this.mesh = createMesh(this.canvas);
    if (!this.mesh) return false;
    this.figure = createCanvas().getContext('2d');
    this.canvas.onclick = () => this.#cheer();
    this.lookX = new Spring(60, 13);
    this.lookY = new Spring(60, 13);
    this.lagX = new Spring(45, 5);
    this.lagY = new Spring(45, 5);
    this.squash = new Spring(260, 11);
    return true;
  }

  #cheer() {
    if (this.still) return;
    this.joy = JOY_SECONDS;
    this.squash.velocity = 14;
  }

  #trackPointer(e) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width) return;
    const clamp = (v) => Math.max(-1, Math.min(1, v));
    this.pointer = [
      clamp((e.clientX - rect.left - rect.width / 2) / (rect.width * 1.2)),
      clamp((e.clientY - rect.top - rect.height / 2) / (rect.height * 1.2)),
    ];
    this.pointerAge = 0;
  }

  /** 指针停下一会儿后改为自己东张西望。 */
  #gazeTarget() {
    if (this.pointerAge < GAZE_HOLD_SECONDS) return this.pointer;
    const t = this.time;
    return [Math.sin(t * 0.7) * 0.55 + Math.sin(t * 1.9) * 0.2, Math.sin(t * 0.9 + 1) * 0.3];
  }

  #draw() {
    const { gl, locations } = this.mesh;
    const t = this.time;
    const [lookX, lookY] = [this.lookX.value, this.lookY.value];
    const blink = (t - this.nextBlink) / BLINK_SECONDS;
    const openness = blink > 0 && blink < 1 ? Math.abs(blink * 2 - 1) : 1;

    const ctx = this.figure;
    const scale = (TEXTURE_SIZE / PORTRAIT_SIZE) * FIGURE_SCALE;
    const margin = (TEXTURE_SIZE * (1 - FIGURE_SCALE)) / 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    ctx.setTransform(scale, 0, 0, scale, margin, margin);
    drawPortrait(ctx, {
      roleKey: this.roleKey,
      registry: this.registry,
      palette: this.palette,
      sprites: this.sprites,
      time: t,
      drawFace: (target, ink) => drawFace(target, ink, { lookX, lookY, openness, joy: this.joy }),
    });

    gl.viewport(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ctx.canvas);
    gl.uniform1f(locations.breath, Math.sin(t * 2.1));
    gl.uniform1f(locations.sway, Math.sin(t * 1.3) * 0.03);
    gl.uniform1f(locations.squash, this.squash.value);
    gl.uniform1f(locations.hop, Math.sin((1 - this.joy / JOY_SECONDS) * Math.PI * 2) ** 2 * 0.09 * Math.sign(this.joy));
    gl.uniform2f(locations.look, lookX, -lookY);
    gl.uniform2f(locations.lag, this.lagX.value, -this.lagY.value);
    gl.drawArrays(gl.TRIANGLES, 0, GRID * GRID * 6);
  }
}
