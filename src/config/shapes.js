// 场地轮廓：多边形的顶点，占外接矩形宽高的比例，按屏幕坐标顺时针书写。

/** 手绘边框：没有固定的顶点，不在 SHAPE_CATALOG 里。 */
export const FREE_SHAPE = 'free';

/** 圆形用正多边形逼近，边数足够多时肉眼看不出棱角。 */
const CIRCLE_SIDES = 48;

export const SHAPE_CATALOG = Object.freeze([
  { key: 'rect', name: '矩形', points: [[0, 0], [1, 0], [1, 1], [0, 1]] },
  {
    key: 'circle',
    name: '圆形',
    points: Array.from({ length: CIRCLE_SIDES }, (_, i) => {
      const angle = (i * 2 * Math.PI) / CIRCLE_SIDES;
      return [0.5 + 0.5 * Math.cos(angle), 0.5 + 0.5 * Math.sin(angle)];
    }),
  },
  { key: 'hexagon', name: '六边形', points: [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]] },
  { key: 'diamond', name: '菱形', points: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]] },
  { key: 'triangle', name: '三角形', points: [[0.5, 0], [1, 1], [0, 1]] },
  { key: 'pentagon', name: '五边形', points: [[0.5, 0], [1, 0.382], [0.809, 1], [0.191, 1], [0, 0.382]] },
].map(Object.freeze));

export const SHAPE_BY_KEY = Object.freeze(
  Object.fromEntries(SHAPE_CATALOG.map((shape) => [shape.key, shape])),
);

/** 轮廓放到指定宽高上的顶点（逻辑像素）。 */
export function shapePoints(key, width, height) {
  return SHAPE_BY_KEY[key].points.map(([x, y]) => ({ x: x * width, y: y * height }));
}
