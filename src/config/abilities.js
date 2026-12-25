// 角色六边形能力面板：前 39 名评级逐字取自《小球对决-39角色六边形面板》总表，其后为自拟。
// 只用于展示，不参与任何战斗结算；新增角色时必须补一行。

/** 六个维度，顺序与下方评级字符串一致。 */
export const ABILITY_AXES = Object.freeze(['破坏力', '生存力', '控场力', '覆盖面', '机动性', '变数·成长']);

/** 等级含义，由低到高；「?」表示随机波动、无法给出固定水准。 */
export const ABILITY_GRADES = Object.freeze({
  E: '超弱',
  D: '弱',
  C: '普通',
  B: '佳',
  A: '卓越',
  '∞': '难以测量',
  '?': '未知 / 随机',
});

/** 每个角色一串六个等级，依次对应 ABILITY_AXES。 */
export const ROLE_ABILITIES = Object.freeze({
  sword: 'ACEDCA',
  vampire: 'BABDCB',
  portal: 'BCBABB',
  shield: 'CACDDB',
  garden: 'CBBBDC',
  frost: 'BCABCC',
  lightning: 'ADCACB',
  charm: 'BCABCB',
  gravity: 'BCAADC',
  wind: 'BCABAC',
  rock: 'ACBBDC',
  magnet: 'BCDABB',
  time: 'CABBCB',
  ember: 'BBCABC',
  hive: 'CDBABB',
  mirror: 'CBBBBA',
  dice: '??CBC∞',
  plague: 'BBBACB',
  tide: 'BBBAAC',
  puppet: 'BBAACB',
  split: 'BBCABA',
  rage: 'ABDDAA',
  brew: 'BBBBAB',
  builder: 'BAAADB',
  ghost: 'BADBAC',
  hunter: 'ABDCAB',
  amber: 'CABBDA',
  stitch: 'BBBABB',
  gladiator: 'ABADBC',
  parasite: 'BBCCCA',
  origami: 'BBAADA',
  bomber: 'ACCBBA',
  chest: '??CBD?',
  bubble: 'CCABCB',
  mimic: '?B???∞',
  referee: 'BBAADA',
  angler: 'BBBBC?',
  shade: 'BCBBBB',
  lux: 'ACDACA',
  tetro: 'BCCACA',
  sweeper: 'ADBACA',
  firework: 'BCCAC?',
  snake: 'BBBBC∞',
  cue: 'ACCACA',
  paint: 'BBAABB',
  chef: 'ABCBC?',
  drum: 'BCCACA',
  snow: 'AAADAA',
  weather: 'DAAAAA',
  train: 'ACBADA',
  cat: 'BBCBB?',
  doll: 'BACBAA',
  frog: 'BACBAB',
  spider: 'BBAACA',
});

/** 由低到高；「?」没有固定水准，排序时始终垫底。 */
const GRADE_ORDER = 'EDCBA∞';

/** 按某一维度的评级排出全部角色 key；同级保持图鉴顺序。 */
export function rolesByAbility(axis, isDescending = true) {
  const rankOf = (key) => GRADE_ORDER.indexOf(ROLE_ABILITIES[key][axis]);
  const isUnknown = (key) => rankOf(key) < 0;
  const direction = isDescending ? -1 : 1;
  return Object.keys(ROLE_ABILITIES)
    .sort((a, b) => isUnknown(a) - isUnknown(b) || direction * (rankOf(a) - rankOf(b)));
}
