// 六边形能力面板：把角色评级画成 SVG 雷达图，颜色继承外层的 --t。
import { ABILITY_AXES, ABILITY_GRADES, ROLE_ABILITIES } from '../../config/abilities.js';

/** 从正上方起顺时针的维度下标：破坏力、机动性、覆盖面、生存力、控场力、变数·成长。 */
const CLOCKWISE_AXES = [0, 4, 3, 1, 2, 5];
/** 等级对应的刻度，最外圈为 6；「?」没有固定水准，落在圆心并以虚线轴标出。 */
const GRADE_LEVELS = { '?': 0, E: 1, D: 2, C: 3, B: 4, A: 5, '∞': 6 };
const MAX_LEVEL = 6;
const RADIUS = 84;
const GRADE_RADIUS = 101;
const LABEL_RADIUS = 122;

function point(index, radius) {
  const angle = (index * Math.PI) / 3;
  return [Math.sin(angle) * radius, -Math.cos(angle) * radius].map((v) => Number(v.toFixed(1)));
}

function axisHtml(index, grade) {
  const [x, y] = point(index, RADIUS);
  let html = `<line x2="${x}" y2="${y}"${grade === '?' ? ' class="unknown"' : ''}/>`;
  for (let level = 1; level < MAX_LEVEL; level++) {
    const [tx, ty] = point(index, (RADIUS * level) / MAX_LEVEL);
    html += `<path d="M-3 0H3" transform="translate(${tx} ${ty}) rotate(${index * 60})"/>`;
  }
  return html;
}

function labelHtml(index, name, grade) {
  const [gx, gy] = point(index, GRADE_RADIUS);
  const [lx, ly] = point(index, LABEL_RADIUS);
  // 文字沿外圈倾斜，下半圈翻转以保持正向可读。
  const tilt = [0, 60, -60, 0, 60, -60][index];
  return (
    `<text class="grade" x="${gx}" y="${gy}">${grade}</text>` +
    `<text class="axis-name" transform="translate(${lx} ${ly}) rotate(${tilt})">${name}</text>`
  );
}

export function abilityRadarHtml(roleKey) {
  const grades = [...ROLE_ABILITIES[roleKey]];
  const axes = CLOCKWISE_AXES.map((axis) => ({ name: ABILITY_AXES[axis], grade: grades[axis] }));
  const shape = axes.map(({ grade }, i) => point(i, (RADIUS * GRADE_LEVELS[grade]) / MAX_LEVEL).join(',')).join(' ');
  const scale = ['A', 'B', 'C', 'D', 'E']
    .map((grade) => `<text x="7" y="${(-RADIUS * GRADE_LEVELS[grade]) / MAX_LEVEL}">${grade}</text>`)
    .join('');
  const summary = ABILITY_AXES.map((name, i) => `${name} ${grades[i]}`).join('，');
  const legend = Object.entries(ABILITY_GRADES)
    .map(([grade, meaning]) => `<span><b>${grade}</b> ${meaning}</span>`)
    .join('');

  return (
    `<figure class="radar"><svg viewBox="-150 -150 300 300" role="img" aria-label="能力面板：${summary}">` +
    `<circle class="rim" r="146"/><circle class="rim-blocks" r="140.5"/><circle class="rim" r="135"/>` +
    `<circle class="dial" r="${RADIUS}"/><polygon points="${shape}"/>` +
    `<g class="axes">${axes.map(({ grade }, i) => axisHtml(i, grade)).join('')}</g>` +
    `<g class="scale">${scale}</g>${axes.map(({ name, grade }, i) => labelHtml(i, name, grade)).join('')}</svg>` +
    `<figcaption>${legend}</figcaption></figure>`
  );
}
