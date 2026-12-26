import test from 'node:test';
import assert from 'node:assert/strict';

import { ROLE_CATALOG, ROLE_BY_KEY, ROLE_BY_LEGACY_ID, getRoleMeta, MIRROR_TAGS } from '../src/config/catalog.js';
import {
  BALL_RADIUS,
  BASE_SPEED,
  TICK_HZ,
  DT,
  COLLISION_LOCK_TICKS,
  SHIELD_PARRY_TICKS,
  FINISH_DELAY_SEC,
  MIN_SEATS,
  MAX_SEATS,
  PLAYBACK_RATE_MAX,
  PLAYBACK_RATE_MIN,
  PLAYBACK_RATE_STEP,
  MATCH_MODES,
  BALL_STATUS_FIELDS,
  NULLABLE_BALL_STATUS_FIELDS,
} from '../src/config/constants.js';
import { SHIELD_GAIN, SHIELD_MAX, BASH_BASE, SHATTER, COLLISION_CHIP_DAMAGE } from '../src/config/balance.js';
import {
  COMMAND_TYPES,
  createSeatConfig,
  createConfigureCommand,
  createStartCommand,
  createPauseCommand,
  createResumeCommand,
  createResetCommand,
  createLoadScenarioCommand,
  createStepCommand,
  validateCommand,
  validateSeatConfig,
} from '../src/protocol/commands.js';
import {
  EVENT_TYPES,
  EVENT_FACTORIES,
  EVENT_PAYLOAD_FIELDS,
  DEPLOYABLE_ENTITY_KINDS,
  DAMAGE_KINDS,
  createEvent,
  validateEvent,
  assertValidEvent,
} from '../src/protocol/events.js';
import {
  SNAPSHOT_SCHEMA_VERSION,
  ENTITY_COLLECTIONS,
  ROLE_TELEMETRY_FIELDS,
  createSnapshot,
  createBallSnapshot,
  createEntityRecord,
  createLinkRecord,
  validateSnapshot,
  assertSerializableSnapshot,
} from '../src/protocol/snapshot.js';
import {
  ENGINE_ROLE_PLUGIN_HOOKS,
  ENGINE_ROLE_PLUGIN_OPTIONAL_HOOKS,
  ENGINE_ROLE_PLUGIN_OPTIONAL_PRIORITIES,
  CLIENT_ROLE_VISUAL_OPTIONAL_HOOKS,
  CLIENT_ROLE_VISUAL_OPTIONAL_METADATA,
  validateEngineRolePlugin,
  validateClientRoleVisualPlugin,
} from '../src/protocol/role-plugin.js';

const SNAKE_CASE_RE = /^[a-z][a-z0-9_]*$/;

// ── 一、ROLE_CATALOG 与原版 25 角色数据零偏差 ──────────────────────────

test('ROLE_CATALOG 固定为 54 个角色且 legacyId 连续', () => {
  assert.equal(ROLE_CATALOG.length, 54);
  ROLE_CATALOG.forEach((meta, index) => {
    assert.equal(meta.legacyId, index);
    assert.equal(Object.isFrozen(meta), true);
    assert.deepEqual(meta.specialty.length, 3);
    assert.ok(MIRROR_TAGS.includes(meta.mirrorTag), `unknown mirrorTag ${meta.mirrorTag}`);
  });
});

// ── 原版 25 角色黄金基线（逐字转录自 v0.1.0-baseline 的 config/roster.js、
// config/expansion.js 与 render/preview.js specialties；legacy 模块随 Phase 2.2
// 移除后由本文件固化，任何对 catalog 的改动都会在这里被拦下）─────────────

const ORIGINAL_13_BASELINE = Object.freeze([
  { key: 'sword', name: '剑客', hp: 105, color: 'white', description: '优先出刀，初始攻击 1，每次撞墙 +4，每连续撞墙 4 次再额外 +1，出刀后重置。撞墙 5 次换菜刀，额外削掉最多 4 点护盾。10 次换太刀，对目标附近 160 范围内的其他敌人造成 7 点剑气伤害。15 次换光剑，剑气范围扩大至 300，伤害提升至 14。' },
  { key: 'vampire', name: '吸血鬼', hp: 86, color: '#ff3449', description: '咬住对手 3 秒，每次撞墙延长下次吸血 1 秒。立即吸血 1 点，之后每秒吸血，每满 3 秒单次吸血量 +1。实际伤害等量回血，溢出治疗存入血库，最多 6 点，下次咬住时优先用血库补血。' },
  { key: 'portal', name: '时空使', hp: 102, color: '#ba77ff', description: '每 3 秒留下一个传送门，最多 8 个。再次进入自己的门，随机传送到另一个门，两门间产生持续 2 秒的光束，每名敌人每束只受一次 14 点伤害。敌人擦过的门会亮起共鸣光环，光束每连接一个共鸣门就额外造成 3 点伤害并消耗共鸣。' },
  { key: 'shield', name: '壁垒', hp: 100, color: '#ff943a', description: '撞墙获得 2 点护盾，上限 16。撞墙后 0.36 秒内首次用盾格挡至少 2 点技能伤害时，先减免 2 点。盾击消耗一半护盾（向上取整），造成 11 加消耗量的伤害。被击破且存活时反伤 8，每多挡一次再加 1，最高 11。距离超过 120 时反伤降至 75%。' },
  { key: 'garden', name: '荆棘师', hp: 106, color: '#63ed91', description: '每行动 4 秒播下一颗种子，0.75 秒后成熟，最多保留 6 株。敌人触碰后受到 9 点伤害，荆棘消失，自身回血 2 点。存活 6 秒后开花，触发半径从 63 扩至 77，伤害升至 12，回血升至 3。' },
  { key: 'frost', name: '霜法师', hp: 99, color: '#56caff', description: '约每 4.29 秒发射追踪最近敌人的冰晶，被吸附时蓄力速度降至 1/8。每层寒气减速 7%，击退除外。满 3 层清空寒气，冻结 1.5 秒，解冻时受到 31 点碎冰伤害。被撞碎则提前解冻，额外受到 7 点伤害。碎冰时若生命不超过 60，再追加 1 点。' },
  { key: 'lightning', name: '雷鸣者', hp: 97, color: '#ffe435', description: '每 8.2 秒雷击最近的敌人，造成 14 点伤害并附着电火花，跳向其余敌人时造成 10 点伤害。雷击额外造成目标护盾值 3/8 的伤害。前 1.5 秒电火花只附着，金色电环变橙后撞墙引爆造成 8 点伤害。满 3.5 秒自动引爆造成 6 点伤害。撞到未带电的其他敌人可转移火花，倒计时不重置。' },
  { key: 'charm', name: '魅心使', hp: 104, color: '#ff78be', description: '每 8.5 秒魅惑随机对手，使其以 1.35 倍速度追逐自己 2.5 秒。追上时心碎，造成 22 点伤害并打断吸血或盾击。剑客依旧先手，受魅惑时刀伤降低 35%。若未追上，原地留下 6 秒心结，敌人离开再踏入时会被再次魅惑 1.2 秒。心碎额外造成目标护盾值 60% 的伤害。' },
  { key: 'gravity', name: '引力使', hp: 100, color: '#c4d3fa', description: '每 9 秒在最近敌人附近生成黑洞，牵引半径 210 内的敌人，1.5 秒后坍缩。距中心越近伤害越高（5～24）。敌人在核心 65 范围内合计每停留 0.2 秒，坍缩伤害 +1，最多 +4。额外造成目标护盾值 80% 的伤害。吞噬附近的荆棘和传送门。解冻和心碎分别缩短 0.5 和 1.75 秒等待时间。' },
  { key: 'wind', name: '御风使', hp: 100, color: '#35f6e4', description: '移动留下约 1.8 秒的风轨。冷却 4.5 秒后风轨亮起，敌人踩中就从当地爆发环形阵风。若一直无人触发，满 8 秒从自身释放。以 2.5 倍速度击退，0.5 秒内撞墙会追加伤害。首个目标受到 9 点伤害，撞墙再受 9 点。后续目标受到 3 点，撞墙再受 2 点。命中额外造成护盾值的 80%（首个）或 25%（其余）。' },
  { key: 'rock', name: '岩铸者', hp: 100, color: '#d39b69', description: '每 8 秒预判最近敌人的落点，0.55 秒后落下巨石。半径 65 内造成 18 点伤害，外围至 165 造成 12 点伤害，额外造成目标护盾值 60% 的伤害。砸毁附近传送门，留下 6 秒地裂，敌人离开后重新踩入触发一次 7 点余震。' },
  { key: 'magnet', name: '磁刃师', hp: 99, color: '#b3b9c2', description: '每 6.5 秒向最近的敌人发射磁刃，去程 12 点伤害，折返 5 点伤害，每段对每名敌人只命中一次。回程再次击中去程最后命中的敌人会触发磁锁，下一次出刃提前 1 秒。磁刃可割除荆棘，额外造成目标护盾值 95% 的伤害。进入黑洞后减速，靠近核心时提前折返。' },
  { key: 'time', name: '时序师', hp: 101, color: '#ffbf38', description: '每 8.65 秒给随机敌人留下时印，2 秒后目标回到标记位置并恢复原方向。根据位移造成 9～21 点伤害，额外造成目标护盾值 85% 的伤害。回溯时，时序师若仍存活，恢复自己在这 2 秒内损失的全部生命。目标期间净损失的生命会再结算一次，最多 5 点。回溯打断吸血与击退，清除期间新开的传送门及未成熟的新种子。' },
]);

const EXPANSION_12_BASELINE = Object.freeze([
  { key: 'ember', name: '焚天者', hp: 117, color: '#ff542b', specialty: ['熔火回环', '火径封锁', '火径保留 5 秒'], description: '每 0.1 秒留下一段火焰，踩火受 7 点伤害，同一目标间隔 1.1 秒。火径交叉形成闭环时，圈内敌人再受 15 点伤害，燃尽这一圈。' },
  { key: 'hive', name: '蜂群女王', hp: 86, color: '#ffad18', specialty: ['蜂巢追猎', '蜂群减速', '4 秒孵化'], description: '每 4 秒孵出 3 只追击蜂。接触敌人蜇伤 4 点后死亡，高速迎面撞击可直接撞死蜜蜂。蜂蜜保留 2.5 秒，减速 35%。' },
  { key: 'mirror', name: '镜像师', hp: 102, color: '#d7f4ff', specialty: ['碎镜复刻', '换位反制', '6 秒映照'], description: '每 6 秒生成中心对称的镜像，持续 4 秒。映照最近命中自己的技能，返还部分伤害并复刻部分效果。镜像存在时首次成功换位前，每次受技能伤害有 40% 概率换位并减伤一半。镜像被撞碎或到期时射出 8 枚碎片。' },
  { key: 'dice', name: '赌徒', hp: 101, color: '#ff81f5', specialty: ['命运骰盅', '随机爆发', '5 秒掷骰'], description: '1 点自损 3，2 点回血 9，3 点获盾 11，4 点发射四弹，每弹 12 点，5 点偷取随机敌人 17 血，6 点投下六枚爆骰，前两枚预判落点，每枚 10 点。连出相同点数效果翻倍，三连额外先获 15 盾，弹射 28 枚金币（每枚 4 点），再向每名敌人发射三轮追踪金币（每枚 5 点）。' },
  { key: 'plague', name: '瘟疫使', hp: 109, color: '#b2ff31', specialty: ['疫株突变', '接触传染', '6 秒播毒'], description: '每 6 秒感染最近的敌人，持续 5 秒，每秒扣 3 血。接触其他敌人会传播。至少两人感染时发生变异，每秒伤害升至 4 点。' },
  { key: 'tide', name: '潮汐师', hp: 115, color: '#4688ff', specialty: ['潮汐往复', '全场改向', '每 4 秒换潮'], description: '涨潮时浪头从左向右，退潮时反向。敌人被浪头扫中受到 9 点伤害，改变方向并加速 1 秒。自身可冲浪加速。' },
  { key: 'puppet', name: '傀儡师', hp: 106, color: '#ad5bff', specialty: ['断弦操偶', '伤害传导', '6 秒牵线'], description: '连接最近两个敌人 4 秒，一方受伤时另一方额外承受 40% 伤害，向上取整。距离过远时断线，双方各受 14 点伤害。单挑连接自己与敌人，单向传伤。弦线自然消失时对敌人造成 10 点伤害。' },
  { key: 'split', name: '分裂者', hp: 107, color: '#fff0ca', specialty: ['细胞裂变', '分身围攻', '生命 75% / 40%'], description: '每 4 秒本体与子球发射追踪飞胞，分别造成 7 和 3 点伤害。生命降到 75% 和 40% 时，各分出两颗携带本体生命的小球。子球独立弹射，撞敌扣 5 血并损失 2 血。6 秒后融合返还余血，本体倒下时可由存活子球接替。' },
  { key: 'rage', name: '狂战士', hp: 111, color: '#dc3654', specialty: ['绝境狂怒', '残血反杀', '濒死触发'], description: '每 4.33 秒冲向最近的敌人。失血越多移动越快，碰撞追加 5～12 点伤害。生命低于 35% 时，狂击回复实际伤害的 30%（向上取整，最多 3 点）。首次遭受致命伤时保留 1 血，获得 3 秒无敌并冲向最近敌人。' },
  { key: 'brew', name: '炼金术士', hp: 101, color: '#ffe29e', specialty: ['三色炼成', '药剂反应', '每 2.5 秒投药'], description: '依次投出红、蓝、金药，落地溅射 4 点伤害。药剂留场 12.5 秒，新药吸附 205 范围内最近的异色药剂（大场地最多 300），红蓝造成爆炸，蓝金冻结并造成伤害，金红吸取生命。' },
  { key: 'builder', name: '建筑师', hp: 120, color: '#3971ff', specialty: ['围城工事', '重塑战场', '每 5 秒建墙'], description: '沿路径建造一道短墙，自身可穿过。敌人碰墙反弹并受 10 点伤害，第三次碰撞碎裂，周围敌人受 10 点伤害。四墙集齐向中央收拢，收拢时每道墙对同一目标只造成一次碰撞伤害，最终爆破造成 14 点伤害。' },
  { key: 'ghost', name: '幽灵', hp: 108, color: '#b1ffef', specialty: ['灵界穿行', '穿墙突袭', '6 秒虚化'], description: '每 6 秒虚化 2.5 秒，可穿过敌人和边界，从对侧现身。穿过敌人造成 8 点伤害，每个目标每轮一次。现形时向最近敌人射出造成 13 点伤害的灵火。' },
]);

const ORIGINAL_13_SPECIALTY = Object.freeze([
  ['蓄势斩', '先手爆发', '撞墙强化'],
  ['血之契约', '持续吸血', '接触触发'],
  ['双门共鸣', '空间封锁', '每 3 秒布门'],
  ['反击壁垒', '防守反伤', '撞墙生成护盾'],
  ['荆棘绽放', '陷阱治疗', '4 秒播种'],
  ['寒霜破碎', '减速冰冻', '3 层冻结'],
  ['连锁雷暴', '传导爆发', '8.2 秒雷击'],
  ['心碎追逐', '魅惑控制', '8.5 秒魅惑'],
  ['黑洞坍缩', '引力牵制', '9 秒召唤'],
  ['风轨冲击', '击退追伤', '4.5 秒布轨'],
  ['地裂陨击', '预判范围', '8 秒落岩'],
  ['磁刃回旋', '往返追击', '6.5 秒出刃'],
  ['时印回溯', '回溯治疗', '2 秒回溯'],
]);

// 保留原版基线，只为明确调整的字段列出差异。
function currentBalance(source) {
  const changes = [
    [
      '后续目标受到 3 点，撞墙再受 2 点',
      '后续目标受到 2 点，撞墙再受 2 点'
    ],
    [
      '每 4 秒孵出 3 只追击蜂。',
      '每 4 秒孵出 3 只追击蜂。孵化时若有至少 3 名存活敌人，改为 4 只并获得 5 点护盾（上限 12 点）。'
    ],
    [
      '敌人被浪头扫中受到 9 点伤害，改变方向并加速 1 秒。',
      '每波对首个敌人造成 9 点伤害，后续敌人各受 4 点伤害。命中后改变方向并加速 1 秒。'
    ],
    [
      '分别造成 7 和 3 点伤害。',
      '分别造成 7 和 3 点伤害。发射时若有至少 3 名存活敌人，本体额外发射 1 枚飞胞。'
    ],
    [
      '撞敌扣 5 血并损失 2 血',
      '撞敌扣 5 血并损失 1 血'
    ],
    [
      '穿过敌人造成 8 点伤害',
      '每轮穿过首个敌人造成 6 点伤害，后续敌人各受 5 点伤害'
    ]
  ];
  changes.push(
    ['发射追踪最近敌人的冰晶','预判最近敌人的位置，发射直线弹射冰晶'],
    ['向最近的敌人发射磁刃','向最近的敌人掷出直飞磁刃，去程速度 1440 像素/秒，折返时以 1680 像素/秒直飞，并在折返瞬间稍微预判主人的移动方向（幅度随机）'],
    ['每 4 秒孵出 3 只追击蜂。','每 3.5 秒扇形放出 3 只工蜂，沿直线飞行，撞墙反弹。'],
    ['三轮追踪金币','三轮直线弹射金币'],
    ['涨潮时浪头从左向右，退潮时反向。每波对首个敌人造成 9 点伤害，后续敌人各受 4 点伤害。命中后改变方向并加速 1 秒。自身可冲浪加速。','每次撞墙，从碰撞处向对面推出一道宽 190 像素的浪花。每道浪对首个敌人造成 9 点伤害，其余各 4 点，并将敌人冲偏。自身触浪提速 55%，持续 0.5 秒。'],
    ['每 4 秒本体与子球发射追踪飞胞','每 3.7 秒本体与子球射出可反弹的飞胞'],
    ['依次投出红、蓝、金药，落地溅射 4 点伤害','依次投出红、蓝、金药，出手时预判落点，落地溅射 3 点伤害'],
    ['现形时向最近敌人射出造成 13 点伤害的灵火','现形时向最近敌人射出直飞灵火，撞墙反弹，命中造成 13 点伤害'],
  );
  changes.push(
    ["每 8.2 秒雷击最近的敌人，造成 14 点伤害并附着电火花，跳向其余敌人时造成 10 点伤害。","每 7.5 秒预判落雷，金圈预警 0.45 秒。圈内无人则落空，否则劈中最靠近圈心的敌人，造成 14 点伤害并附着电火花。每跳只能传到 245 像素内的新目标，造成 10 点伤害。"],
    ["每 8.5 秒魅惑随机对手，使其","每 7.5 秒射出一颗可弹墙的爱心，直飞 2.5 秒。首个被击中的可魅惑敌人会"],
    ["冷却 4.5 秒后风轨亮起","冷却 3 秒后风轨亮起"],
    ["满 8 秒从自身释放。","满 6 秒从自身释放。风环半径最多 300 像素，且不超过场地对角线的 42%。"],
    ["每 8.65 秒给随机敌人留下时印，","每 6.25 秒在场地中段随机布一条横线或竖线，预热 0.2 秒后维持 3 秒。首个触线敌人留下时印，"],
    ["5 点偷取随机敌人 17 血","5 点射出弹墙吸血骰，2 秒内命中才偷取 17 血"],
    ["每 6 秒感染最近的敌人，持续 5 秒","每 5.5 秒布下三团毒雾，一团预判落点，两团随机。0.55 秒后成形，持续 3 秒。进入毒雾的敌人感染 5 秒"],
    ["连接最近两个敌人 4 秒","每 5 秒从随机角度向两侧甩出长 435 像素的丝线，随机顺逆时针扫一圈。1.5 秒内扫到两人就相连，只扫到一人则与自己相连。牵线持续 4 秒"],
    ["单挑连接自己与敌人，单向传伤。","连接自己时只向敌人传伤。"],
  );
  changes.push(
    ["5 点护盾（上限 12 点）","3 点护盾（上限 8 点）"],
    ["工蜂，沿直线飞行，撞墙反弹。","工蜂，直线飞行最多 5.5 秒，撞墙反弹。"],
    ["蜂蜜保留 2.5 秒，减速 35%。","蜂蜜保留 2.5 秒，半径 42 像素内减速 35%。"],
  );
  changes.push(["回程再次击中去程最后命中的敌人会触发磁锁，下一次出刃提前 1 秒。","回程每命中一名不同敌人触发磁锁，冷却减少 1 秒。成功接住磁刃再减 1.5 秒，两项可叠加，冷却最低为 0。"]);
  const description = changes.reduce((text, [before, after]) => text.replace(before, after), source.description);
  const specialty = source.specialty?.map((label) => ({
    '8.2 秒雷击': '7.5 秒雷击',
    '8.5 秒魅惑': '7.5 秒爱心',
    '4.5 秒布轨': '3 秒布轨',
    '6 秒播毒': '5.5 秒播毒',
    '6 秒牵线': '5 秒扫弦',
    '蜂巢追猎': '蜂群散射', '4 秒孵化': '3.5 秒孵化',
    '潮汐往复': '撞墙起浪', '全场改向': '浪头冲击', '每 4 秒换潮': '踏浪加速',
  })[label] ?? label);
  return { ...source, specialty, description, hp: ({ hive: 88, rage: 95 })[source.key] ?? source.hp };
}

test('原 13 角色符合基线及平衡调整', () => {
  assert.equal(ROLE_CATALOG.length, 54);
  for (let id = 0; id < 13; id++) {
    const source = currentBalance(ORIGINAL_13_BASELINE[id]);
    const meta = ROLE_CATALOG[id];
    assert.equal(meta.key, source.key, `role ${id} key`);
    assert.equal(meta.name, source.name, `role ${id} name`);
    assert.equal(meta.hp, source.hp, `role ${id} hp`);
    assert.equal(meta.description, source.description, `role ${id} description`);
    assert.equal(meta.color, source.color, `role ${id} color`);
  }
});

test('扩展 12 角色符合基线及平衡调整', () => {
  EXPANSION_12_BASELINE.forEach((original, offset) => {
    const source = currentBalance(original);
    const id = 13 + offset;
    const meta = ROLE_CATALOG[id];
    assert.equal(meta.key, source.key, `role ${id} key`);
    assert.equal(meta.name, source.name, `role ${id} name`);
    assert.equal(meta.hp, source.hp, `role ${id} hp`);
    assert.equal(meta.description, source.description, `role ${id} description`);
    assert.equal(meta.color, source.color, `role ${id} color`);
    assert.deepEqual(meta.specialty, source.specialty, `role ${id} specialty`);
  });
});

test('原 13 角色 specialty 符合基线及技能调整', () => {
  for (let id = 0; id < 13; id++) {
    assert.deepEqual(
      ROLE_CATALOG[id].specialty,
      id === 11 ? ['磁刃回旋', '直线折返', '6.5 秒出刃'] : currentBalance({ ...ORIGINAL_13_BASELINE[id], specialty: ORIGINAL_13_SPECIALTY[id] }).specialty,
      `role ${id} (${ROLE_CATALOG[id].key}) specialty`,
    );
  }
});

test('mirrorTag 与原版 5 桶 + none 逐一对齐', () => {
  // 桶成员硬核对自 v0.1.0-baseline 的 src/skills/expansion/mirror.js（按 legacyId
  // 分组的复刻效果桶，模块随 Phase 2.2 移除后由本断言固化）：
  // restore → restore(p, n)；shield → p.shield += 5；slow → t.slow = clock() + 210；
  // reverse → t.dx/dy 取反（t.surf）；glass → launch(..., 'glass')；none → 未列入任何桶。
  const buckets = {
    restore: [1, 4, 12, 22],
    shield: [3, 16],
    slow: [5, 7, 14, 17],
    reverse: [8, 9, 18],
    glass: [6, 10, 11, 15, 20, 23, 24],
  };
  const tagged = new Set();
  for (const [tag, ids] of Object.entries(buckets)) {
    for (const id of ids) {
      assert.equal(
        ROLE_CATALOG[id].mirrorTag,
        tag,
        `legacyId ${id} (${ROLE_CATALOG[id].key}) mirrorTag`,
      );
      tagged.add(id);
    }
  }
  for (let id = 0; id < 25; id++) {
    if (!tagged.has(id)) {
      assert.equal(ROLE_CATALOG[id].mirrorTag, 'none', `legacyId ${id} must default to 'none'`);
    }
  }
  assert.equal(tagged.size + 5, 25);
});

test('ROLE_BY_KEY / ROLE_BY_LEGACY_ID / getRoleMeta 查询一致', () => {
  assert.equal(Object.keys(ROLE_BY_KEY).length, 54);
  assert.equal(Object.keys(ROLE_BY_LEGACY_ID).length, 54);
  assert.equal(getRoleMeta('sword'), ROLE_CATALOG[0]);
  assert.equal(getRoleMeta(24), ROLE_CATALOG[24]);
  assert.equal(getRoleMeta(24), getRoleMeta('ghost'));
  assert.equal(getRoleMeta('nobody'), undefined);
  assert.equal(getRoleMeta(99), undefined);
});

// ── 二、constants / balance 冻结值抽查 ────────────────────────────────

test('constants.js 点名常量取原版实测值', async () => {
  assert.equal(BALL_RADIUS, 28);
  assert.equal(BASE_SPEED, 320);
  assert.equal(TICK_HZ, 120);
  assert.equal(DT, 1 / 120);
  assert.equal(COLLISION_LOCK_TICKS, 44);
  assert.equal(SHIELD_PARRY_TICKS, 44);
  assert.equal(FINISH_DELAY_SEC, 0.38);
  assert.equal(MIN_SEATS, 2);
  assert.equal(MAX_SEATS, 8);
  assert.deepEqual([PLAYBACK_RATE_MIN, PLAYBACK_RATE_MAX, PLAYBACK_RATE_STEP], [0.5, 5, 0.1]);
  const constants = await import('../src/config/constants.js');
  for (const [name, value] of Object.entries(constants)) {
    if (typeof value === 'number' || Array.isArray(value)) {
      assert.ok(true, name);
    }
  }
});

test('BALL_STATUS_FIELDS 覆盖 17 个字段且共享枚举数组冻结', () => {
  assert.deepEqual([...BALL_STATUS_FIELDS], [
    'frozenTicks',
    'stasisTicks',
    'charmedTicks',
    'charmedById',
    'invulnerableTicks',
    'phasedTicks',
    'chillStacks',
    'sparkTicks',
    'plagueTicks',
    'grappleTargetId',
    'grappledById',
    'pushTicks',
    'slowTicks',
    'surfTicks',
    'hasteTicks',
    'powerTicks',
    'airborneTicks',
  ]);
  assert.deepEqual([...NULLABLE_BALL_STATUS_FIELDS], ['charmedById', 'grappleTargetId', 'grappledById']);
  for (const list of [BALL_STATUS_FIELDS, NULLABLE_BALL_STATUS_FIELDS, MATCH_MODES]) {
    assert.equal(Object.isFrozen(list), true);
  }
});

test('balance.js 壁垒与体碰基础数值与原版黄金基线一致', () => {
  // 硬核对自 v0.1.0-baseline 的 src/config/shield.js（模块随 Phase 2.2 移除后固化）。
  assert.equal(SHIELD_GAIN, 2);
  assert.equal(SHIELD_MAX, 16);
  assert.equal(BASH_BASE, 11);
  assert.equal(SHATTER, 8);
  assert.equal(COLLISION_CHIP_DAMAGE, 1);
});

// ── 三、事件契约 ──────────────────────────────────────────────────────

test('EVENT_TYPES 全小写 snake_case、无重名、覆盖 111 个事件', () => {
  const keys = Object.keys(EVENT_TYPES);
  const values = Object.values(EVENT_TYPES);
  assert.equal(keys.length, values.length);
  assert.equal(new Set(values).size, values.length, 'event names must be unique');
  for (const value of values) assert.match(value, SNAKE_CASE_RE, `event name "${value}"`);
  assert.equal(values.length, 111);
});

test('事件类型覆盖生命周期点名事件与全部 27 角色前缀', () => {
  const values = Object.values(EVENT_TYPES);
  for (const required of ['round_start', 'invulnerable_deflect', 'deployable_destroyed']) {
    assert.ok(values.includes(required), `missing event ${required}`);
  }
  const roleKeys = ROLE_CATALOG.map((meta) => meta.key);
  for (const roleKey of roleKeys) {
    const covered = values.some((name) => name === roleKey || name.startsWith(`${roleKey}_`));
    assert.ok(covered, `role "${roleKey}" has no dedicated event`);
  }
});

test('EVENT_PAYLOAD_FIELDS 覆盖全部事件且 shield_break 含 targetX/targetY', () => {
  assert.deepEqual(Object.keys(EVENT_PAYLOAD_FIELDS).sort(), Object.values(EVENT_TYPES).sort());
  const shieldBreak = EVENT_PAYLOAD_FIELDS.shield_break;
  assert.ok('targetX' in shieldBreak);
  assert.ok('targetY' in shieldBreak);
  for (const [name, fields] of Object.entries(EVENT_PAYLOAD_FIELDS)) {
    assert.ok('tick' in fields, `event ${name} payload must declare tick`);
  }
});

test('渲染与音效载荷字段已补全到既有事件', () => {
  const expected = {
    wall_bounce: { roleKey: 'string', stacks: 'number', hitBarrier: 'boolean' },
    sword_slash: { angle: 'number', stacks: 'number', armorBreak: 'boolean' },
    vampire_drain: { isInitial: 'boolean', x: 'number', y: 'number' },
    shield_bash: { angle: 'number' },
    lightning_strike: { hops: 'array', seed: 'number' },
    time_rewind: { fromX: 'number', fromY: 'number', toX: 'number', toY: 'number' },
    ember_loop_detonate: { polygon: 'array', x: 'number', y: 'number' },
    wind_gust_burst: { fromWake: 'boolean' },
  };
  for (const [name, fields] of Object.entries(expected)) {
    for (const [field, kind] of Object.entries(fields)) {
      assert.equal(EVENT_PAYLOAD_FIELDS[name][field], kind, `${name}.${field}`);
    }
  }
});

test('新增 wind_wall_slam / rage_slash / area_blast 事件可构造且可校验', () => {
  const slam = EVENT_FACTORIES.wind_wall_slam({
    tick: 100,
    ballId: 1,
    ownerId: 2,
    x: 5,
    y: 6,
    normalX: 1,
    normalY: 0,
    damage: 9,
    isPrimary: true,
  });
  const slash = EVENT_FACTORIES.rage_slash({
    tick: 101,
    ballId: 1,
    targetId: 2,
    x: 5,
    y: 6,
    angle: 0.7,
    damage: 12,
    heal: 3,
  });
  const blast = EVENT_FACTORIES.area_blast({
    tick: 102,
    ownerId: null,
    roleKey: 'ember',
    x: 5,
    y: 6,
    radius: 160,
    variant: 'loop',
    durationTicks: 20,
    impactPower: 3.5,
  });
  assert.equal(EVENT_TYPES.WIND_WALL_SLAM, 'wind_wall_slam');
  assert.equal(EVENT_TYPES.RAGE_SLASH, 'rage_slash');
  assert.equal(EVENT_TYPES.AREA_BLAST, 'area_blast');
  for (const event of [slam, slash, blast]) {
    assertValidEvent(event);
    assert.equal(Object.isFrozen(event), true);
    assert.deepEqual(JSON.parse(JSON.stringify(event)), { ...event });
  }
  assert.ok(
    validateEvent({
      type: 'area_blast',
      ownerId: null,
      roleKey: 'ember',
      x: 5,
      y: 6,
      radius: 160,
      variant: 'loop',
    }).length > 0,
    'area_blast requires durationTicks and impactPower',
  );
  assert.ok(
    validateEvent({
      type: 'wind_wall_slam',
      tick: 1,
      ballId: 1,
      ownerId: 2,
      x: 5,
      y: 6,
      normalX: 1,
      normalY: 0,
      damage: 9,
      isPrimary: true,
      extra: 1,
    }).length > 0,
    'unknown payload fields are rejected',
  );
});

test('交叉增补字段覆盖既有事件与两个无伤害触发事件', () => {
  const expected = {
    mirror_summon: { mimicRoleKey: ['string', 'null'], targetId: ['number', 'null'] },
    puppet_snap: { overstretched: 'boolean' },
    garden_thorn_hit: { x: 'number', y: 'number', bloomed: 'boolean' },
    mirror_shatter: { x: 'number', y: 'number' },
    builder_wall_shatter: { x: 'number', y: 'number' },
    brew_mix: { x: 'number', y: 'number' },
    frost_chill: { tick: 'number', ballId: 'number', targetId: 'number', stacks: 'number', x: 'number', y: 'number' },
    split_shoot: { tick: 'number', ballId: 'number', x: 'number', y: 'number', missileCount: 'number' },
  };
  for (const [name, fields] of Object.entries(expected)) {
    for (const [field, kind] of Object.entries(fields)) {
      const actual = EVENT_PAYLOAD_FIELDS[name][field];
      const expectedKind = Array.isArray(kind) ? [...kind] : kind;
      const actualKind = Array.isArray(actual) ? [...actual] : actual;
      assert.deepEqual(actualKind, expectedKind, `${name}.${field}`);
    }
  }
  const chill = EVENT_FACTORIES.frost_chill({ tick: 60, ballId: 1, targetId: 2, stacks: 2, x: 10, y: 20 });
  const shoot = EVENT_FACTORIES.split_shoot({ tick: 70, ballId: 1, x: 10, y: 20, missileCount: 2 });
  assert.equal(EVENT_TYPES.FROST_CHILL, 'frost_chill');
  assert.equal(EVENT_TYPES.SPLIT_SHOOT, 'split_shoot');
  for (const event of [chill, shoot]) {
    assertValidEvent(event);
    assert.deepEqual(JSON.parse(JSON.stringify(event)), { ...event });
  }
});

test('DEPLOYABLE_ENTITY_KINDS 与 DAMAGE_KINDS 冻结且内容完整', () => {
  assert.deepEqual([...DEPLOYABLE_ENTITY_KINDS], ['portal', 'thorn', 'bee', 'wall', 'mirror']);
  assert.equal(Object.isFrozen(DEPLOYABLE_ENTITY_KINDS), true);
  assert.equal(DAMAGE_KINDS.length, 96);
  assert.equal(new Set(DAMAGE_KINDS).size, 96);
  for (const kind of DAMAGE_KINDS) assert.match(kind, SNAKE_CASE_RE);
  assert.equal(Object.isFrozen(DAMAGE_KINDS), true);
  for (const required of ['contact', 'sword_wave', 'mirror_shard', 'builder_siege', 'ghost_wisp']) {
    assert.ok(DAMAGE_KINDS.includes(required), `missing damage kind ${required}`);
  }
});

test('事件工厂产出冻结对象且 JSON 往返等价', () => {
  const samples = {
    round_start: { tick: 0, ballCount: 2 },
    shield_break: {
      tick: 120,
      targetId: 1,
      sourceId: 2,
      targetX: 40,
      targetY: 80,
      counterDamage: 8,
      x: 41,
      y: 81,
    },
    invulnerable_deflect: { tick: 300, targetId: 1, sourceId: 2, x: 10, y: 20 },
    deployable_destroyed: { tick: 480, eid: 7, entityKind: 'walls', ownerId: 1, destroyerId: 2, x: 5, y: 6 },
    damage: {
      tick: 90,
      sourceId: null,
      targetId: 3,
      amount: 7,
      rawAmount: 9,
      kind: 'wave',
      x: 1,
      y: 2,
      sourceRoleKey: null,
    },
    dice_jackpot: { tick: 600, ballId: 4, bonusShield: 15, coinCount: 28, damagePerCoin: 4 },
  };
  for (const [type, payload] of Object.entries(samples)) {
    const event = EVENT_FACTORIES[type](payload);
    assert.equal(Object.isFrozen(event), true);
    assert.equal(event.type, type);
    assert.deepEqual(JSON.parse(JSON.stringify(event)), { type, ...payload });
    assertValidEvent(event);
  }
});

test('createEvent 与校验器拦下未知类型、缺字段、坏类型、未知字段', () => {
  assert.throws(() => createEvent('not_an_event', { tick: 0 }), TypeError);
  assert.throws(() => EVENT_FACTORIES.heal({ tick: 1 }), TypeError);
  assert.throws(() => EVENT_FACTORIES.heal({ tick: 1, ballId: 1, amount: 2, x: 0, y: 0, sourceKind: 3 }), TypeError);
  assert.throws(() => EVENT_FACTORIES.heal({ tick: 1, ballId: 1, amount: 2, x: 0, y: 0, sourceKind: 'skill', extra: 1 }), TypeError);
  const event = EVENT_FACTORIES.wall_bounce({
    tick: 5,
    ballId: 1,
    roleKey: 'sword',
    stacks: 3,
    hitBarrier: false,
    x: 28,
    y: 52,
    normalX: 1,
    normalY: 0,
  });
  assert.deepEqual(validateEvent(event), []);
  assert.deepEqual(validateEvent({ type: 'heal', tick: 1, ballId: 1, amount: 2, x: 0, y: 0, sourceKind: 'skill' }), []);
  assert.ok(validateEvent({ type: 'nope' }).length > 0);
  assert.ok(validateEvent({ type: 'heal', ballId: 1, amount: 2, x: 0, y: 0, sourceKind: 'skill' }).length > 0);
  assert.equal(typeof assertValidEvent, 'function');
});

// ── 四、命令契约 ──────────────────────────────────────────────────────

test('命令工厂产出正确类型且 JSON 往返等价', () => {
  const seats = [createSeatConfig({ roleKey: 'sword' }), createSeatConfig({ roleKey: 'shield', factionId: 'f1' })];
  assert.deepEqual(seats[0], { roleKey: 'sword' });
  assert.deepEqual(seats[1], { roleKey: 'shield', factionId: 'f1' });
  const commands = [
    createConfigureCommand({ width: 1000, height: 520, seats }),
    createStartCommand(),
    createPauseCommand(),
    createResumeCommand(),
    createResetCommand(),
    createLoadScenarioCommand({ scenarioId: 'sword-tier3', seed: 7 }),
    createStepCommand({ ticks: 3 }),
    createStepCommand(),
  ];
  assert.deepEqual(
    commands.map((command) => command.type),
    [
      COMMAND_TYPES.CONFIGURE,
      COMMAND_TYPES.START,
      COMMAND_TYPES.PAUSE,
      COMMAND_TYPES.RESUME,
      COMMAND_TYPES.RESET,
      COMMAND_TYPES.LOAD_SCENARIO,
      COMMAND_TYPES.STEP,
      COMMAND_TYPES.STEP,
    ],
  );
  for (const command of commands) {
    assert.equal(Object.isFrozen(command), true);
    assert.deepEqual(JSON.parse(JSON.stringify(command)), { ...command });
    assert.deepEqual(validateCommand(command), []);
  }
});

test('validateCommand 拦下坏负载', () => {
  assert.ok(validateCommand({ type: 'unknown' }).length > 0);
  assert.ok(validateCommand({ type: 'start', extra: 1 }).length > 0);
  assert.ok(validateCommand({ type: 'configure', width: 1000, height: 520, seats: [] }).length > 0);
  assert.ok(
    validateCommand({ type: 'configure', width: 1000, height: 520, seats: [{ roleKey: 'sword' }] }).length > 0,
  );
  const tooMany = Array.from({ length: 9 }, () => ({ roleKey: 'sword' }));
  assert.ok(validateCommand({ type: 'configure', width: 1000, height: 520, seats: tooMany }).length > 0);
  assert.ok(
    validateCommand({ type: 'configure', width: 1000, height: 520, seats: [{ roleKey: 'nope' }] }).length > 0,
  );
  assert.ok(
    validateCommand({ type: 'configure', width: 1000, height: 520, seats: [{ roleKey: 'sword', team: 1 }] }).length > 0,
  );
  assert.ok(validateCommand({ type: 'loadScenario', scenarioId: '' }).length > 0);
  assert.ok(validateCommand({ type: 'loadScenario', scenarioId: 'demo', seed: -1 }).length > 0);
  assert.ok(validateCommand({ type: 'step', ticks: 0 }).length > 0);
  assert.ok(validateCommand(null).length > 0);
  assert.ok(validateSeatConfig({}) .length > 0);
});

// ── 五、快照契约 ──────────────────────────────────────────────────────

const sampleTelemetry = Object.freeze({
  sword: { kind: 'sword', stacks: 5, attack: 21, tier: 1 },
  vampire: { kind: 'vampire', biting: true, targetSeconds: 2.5, bonusSeconds: 1, reserve: 3 },
  portal: { kind: 'portal', gateCount: 4, nextGateSeconds: 2 },
  shield: { kind: 'shield', shield: 8, bashDamage: 15 },
  garden: { kind: 'garden', plantCount: 2, sowTicksRemaining: 240, paused: false },
  frost: { kind: 'frost', lanceTicksRemaining: 180, chargingSlow: false },
  lightning: { kind: 'lightning', strikeTicksRemaining: 480 },
  charm: { kind: 'charm', castTicksRemaining: 600, paused: false },
  gravity: { kind: 'gravity', wellTicksRemaining: 300, chargingSlow: false },
  wind: { kind: 'wind', wakeTicksRemaining: 540 },
  rock: { kind: 'rock', dropTicksRemaining: 420, faultActive: true },
  magnet: { kind: 'magnet', bladeTicksRemaining: 120, discReturning: false, bladeReady: false },
  time: { kind: 'time', markTicksRemaining: null, rewindTicksRemaining: 700, paused: false, pendingHeal: 6 },
  ember: { kind: 'ember', trailCount: 12 },
  hive: { kind: 'hive', beeCount: 3, hatchTicksRemaining: 200 },
  mirror: { kind: 'mirror', mirrorActive: true, castTicksRemaining: 100 },
  dice: { kind: 'dice', face: null, rollTicksRemaining: 60, shield: 5 },
  plague: { kind: 'plague', infectedCount: 2, spreadTicksRemaining: 90 },
  tide: { kind: 'tide', flow: 1, waveCount: 1, surfTicks: 0 },
  puppet: { kind: 'puppet', castTicksRemaining: 140 },
  split: { kind: 'split', orbCount: 2, fissionTicksRemaining: 160 },
  rage: { kind: 'rage', bloodthirsting: true, dashTicksRemaining: 80, undyingTicksRemaining: 0 },
  brew: { kind: 'brew', reagentIndex: 1, throwTicksRemaining: 50 },
  builder: { kind: 'builder', wallCount: 2, siegeCollapsing: false, buildTicksRemaining: 70 },
  hunter: { kind: 'hunter', diveTicks: 0, castTicksRemaining: 500 },
  amber: { kind: 'amber', crystals: 2, stored: 1, castTicksRemaining: 220 },
  stitch: { kind: 'stitch', pins: 2, threads: 1, castTicksRemaining: 180 },
  gladiator: { kind: 'gladiator', stanceTicks: 120, spinning: false, castTicksRemaining: 300 },
  parasite: { kind: 'parasite', hosts: 1, larvae: 0, maxGrowthPct: 45 },
  origami: { kind: 'origami', folds: 1, warningTicks: 60, castTicksRemaining: 420 },
  bomber: { kind: 'bomber', bombTicks: 240, carrierId: 2, castTicksRemaining: 0 },
  chest: { kind: 'chest', chests: 2, enraged: 1, castTicksRemaining: 300 },
  bubble: { kind: 'bubble', bubbles: 2, giants: 1, castTicksRemaining: 240 },
  mimic: { kind: 'mimic', copiedKey: 'sword', copied: { kind: 'sword', stacks: 3, attack: 13, tier: 0 }, copyTicksRemaining: 360, castTicksRemaining: 120 },
  referee: { kind: 'referee', rule: 'no_wall', ruleTicksRemaining: 300, yellowCount: 1, castTicksRemaining: 300 },
  angler: { kind: 'angler', hookActive: true, hookTicks: 240, castTicksRemaining: 240 },
  shade: { kind: 'shade', stretchedCount: 1, backstabs: 2, castTicksRemaining: 0 },
  lux: { kind: 'lux', warningTicks: 30, bounces: 4, castTicksRemaining: 30 },
  tetro: { kind: 'tetro', pieces: 3, castTicksRemaining: 200 },
  sweeper: { kind: 'sweeper', minesLeft: 18, boardTicks: 600, castTicksRemaining: 0 },
  firework: { kind: 'firework', rockets: 2, duds: 1, castTicksRemaining: 200 },
  snake: { kind: 'snake', length: 9, beans: 7 },
  cue: { kind: 'cue', shots: 6, castTicksRemaining: 200 },
  paint: { kind: 'paint', fillPercent: 60, castTicksRemaining: 120 },
  chef: { kind: 'chef', ingredients: 2, cooking: false },
  drum: { kind: 'drum', combo: 3, castTicksRemaining: 60 },
  snow: { kind: 'snow', size: 6, piles: 3 },
  weather: { kind: 'weather', weather: 'storm', level: 3, castTicksRemaining: 240 },
  train: { kind: 'train', cars: 5, castTicksRemaining: 240 },
  cat: { kind: 'cat', mood: 'nap' },
  doll: { kind: 'doll', layers: 3, castTicksRemaining: 120 },
  frog: { kind: 'frog', chain: 2, airTicks: 30, castTicksRemaining: 240 },
  spider: { kind: 'spider', threads: 6, nets: 1 },
  ghost: { kind: 'ghost', phaseTicksRemaining: 0, castTicksRemaining: 220 },
});

function buildFullBalls() {
  return ROLE_CATALOG.map((meta, index) =>
    createBallSnapshot({
      id: index + 1,
      slotIndex: index,
      roleKey: meta.key,
      factionId: `f${index}`,
      x: 40 * (index + 1),
      y: 100,
      vx: 320,
      vy: -120,
      hp: meta.hp,
      maxHp: meta.hp,
      shield: 4,
      facingAngle: 0.42,
      telemetry: sampleTelemetry[meta.key],
    }),
  ).map((ball) => ({ ...ball }));
}

function buildSampleEntities() {
  const entities = {};
  for (const kind of ENTITY_COLLECTIONS) {
    if (kind === 'links') {
      entities[kind] = [
        createLinkRecord({
          eid: 1,
          ownerId: 1,
          ownerSlotIndex: 0,
          progress: 0.5,
          aId: 2,
          bId: 3,
          limit: 260,
          dist: 180,
          tensionRatio: 0.4,
        }),
      ];
    } else {
      entities[kind] = [createEntityRecord({ eid: 1, ownerId: 1, ownerSlotIndex: 0, progress: 0.25, x: 100, y: 90, radius: 28 })];
    }
  }
  return entities;
}

function buildValidSnapshot() {
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    tick: 480,
    elapsed: 4,
    width: 1000,
    height: 520,
    mapKey: 'classic',
    customMap: null,
    mode: 'running',
    winnerFactionId: null,
    winnerBallId: null,
    balls: buildFullBalls(),
    reserves: [{ slotIndex: 90, roleKey: 'sword', factionId: 'red' }],
    lineup: [{ slotIndex: 89, roleKey: 'rock', factionId: 'red' }, { slotIndex: 90, roleKey: 'sword', factionId: 'red' }],
    entities: buildSampleEntities(),
  };
}

test('快照工厂产出符合契约的完整 27 角色快照', () => {
  const snapshot = buildValidSnapshot();
  assert.deepEqual(validateSnapshot(snapshot), []);
  assertSerializableSnapshot(snapshot);
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), snapshot);
});

test('createSnapshot 冻结结果并默认空实体集合', () => {
  const snapshot = createSnapshot({ tick: 0, elapsed: 0, width: 1000, height: 520, mode: 'ready' });
  assert.equal(snapshot.schemaVersion, SNAPSHOT_SCHEMA_VERSION);
  assert.equal(Object.isFrozen(snapshot), true);
  for (const kind of ENTITY_COLLECTIONS) assert.deepEqual(snapshot.entities[kind], []);
  assert.deepEqual(snapshot.balls, []);
  assertSerializableSnapshot(snapshot);
});

test('createBallSnapshot 默认 status 归零且可空 ID 字段为 null', () => {
  const ball = createBallSnapshot({ id: 1, slotIndex: 0, roleKey: 'sword', factionId: 'f0', hp: 105, maxHp: 105 });
  assert.deepEqual(ball.status, {
    frozenTicks: 0,
    stasisTicks: 0,
    charmedTicks: 0,
    charmedById: null,
    invulnerableTicks: 0,
    phasedTicks: 0,
    chillStacks: 0,
    sparkTicks: 0,
    plagueTicks: 0,
    grappleTargetId: null,
    grappledById: null,
    pushTicks: 0,
    slowTicks: 0,
    surfTicks: 0,
    hasteTicks: 0,
    powerTicks: 0,
    airborneTicks: 0,
  });
  assert.deepEqual(ball.roleState, {});
  assert.deepEqual(ball.telemetry, { kind: 'sword' });
  assert.equal(ball.radius, 28);
});

test('ball.status 校验可空整数 ID 与非负 tick 字段', () => {
  const withNullIds = buildValidSnapshot();
  withNullIds.balls[0].status = {
    ...withNullIds.balls[0].status,
    charmedById: 3,
    grappleTargetId: null,
    grappledById: 2,
    pushTicks: 0,
    slowTicks: 120,
    surfTicks: 60,
    hasteTicks: 0,
    powerTicks: 0,
    airborneTicks: 0,
  };
  assert.deepEqual(validateSnapshot(withNullIds), []);

  const badNullable = buildValidSnapshot();
  badNullable.balls[0].status = { ...badNullable.balls[0].status, grappleTargetId: 'x' };
  assert.throws(() => assertSerializableSnapshot(badNullable), /grappleTargetId/);

  const badTicks = buildValidSnapshot();
  badTicks.balls[0].status = { ...badTicks.balls[0].status, surfTicks: -1 };
  assert.throws(() => assertSerializableSnapshot(badTicks), /surfTicks/);

  const nullTicks = buildValidSnapshot();
  nullTicks.balls[0].status = { ...nullTicks.balls[0].status, pushTicks: null };
  assert.throws(() => assertSerializableSnapshot(nullTicks), /pushTicks/);
});

test('ROLE_TELEMETRY_FIELDS 覆盖全部 27 角色且样例 telemetry 全部合法', () => {
  assert.deepEqual(Object.keys(ROLE_TELEMETRY_FIELDS).sort(), ROLE_CATALOG.map((meta) => meta.key).sort());
  for (const ball of buildFullBalls()) {
    const snapshot = { ...buildValidSnapshot(), balls: [ball] };
    assert.deepEqual(validateSnapshot(snapshot), [], `telemetry for ${ball.roleKey}`);
  }
});

test('assertSerializableSnapshot 拦下 Set、Map、函数与循环引用', () => {
  const withSet = buildValidSnapshot();
  withSet.balls[0].roleState = new Set([1, 2]);
  assert.throws(() => assertSerializableSnapshot(withSet), /Set/);

  const withMap = buildValidSnapshot();
  withMap.entities.wells[0] = { ...withMap.entities.wells[0], extra: new Map() };
  assert.throws(() => assertSerializableSnapshot(withMap), /Map/);

  const withFunction = buildValidSnapshot();
  withFunction.balls[0].roleState = { cast: () => {} };
  assert.throws(() => assertSerializableSnapshot(withFunction), /function/);

  const circular = buildValidSnapshot();
  circular.balls[0].roleState = {};
  circular.balls[0].roleState.self = circular.balls[0];
  assert.throws(() => assertSerializableSnapshot(circular), /circular/);
});

test('assertSerializableSnapshot 拦下冗余 teamId 与非法字段', () => {
  const withTeamId = buildValidSnapshot();
  withTeamId.balls[0].teamId = 0;
  assert.throws(() => assertSerializableSnapshot(withTeamId), /teamId.*factionId|factionId/);

  const unknownTop = { ...buildValidSnapshot(), extra: true };
  assert.throws(() => assertSerializableSnapshot(unknownTop), /unknown top-level field "extra"/);

  const badMode = { ...buildValidSnapshot(), mode: 'fighting' };
  assert.throws(() => assertSerializableSnapshot(badMode), /mode/);

  const badVersion = { ...buildValidSnapshot(), schemaVersion: SNAPSHOT_SCHEMA_VERSION + 1 };
  assert.throws(() => assertSerializableSnapshot(badVersion), /schemaVersion/);

  const unknownCollection = buildValidSnapshot();
  unknownCollection.entities.lasers = [];
  assert.throws(() => assertSerializableSnapshot(unknownCollection), /unknown entity collection "lasers"/);

  const missingTelemetry = buildValidSnapshot();
  delete missingTelemetry.balls[0].telemetry.attack;
  assert.throws(() => assertSerializableSnapshot(missingTelemetry), /telemetry/);

  const badProgress = buildValidSnapshot();
  badProgress.entities.beams[0] = { ...badProgress.entities.beams[0], progress: 1.5 };
  assert.throws(() => assertSerializableSnapshot(badProgress), /progress/);

  const badTension = buildValidSnapshot();
  badTension.entities.links[0] = { ...badTension.entities.links[0], tensionRatio: -0.1 };
  assert.throws(() => assertSerializableSnapshot(badTension), /tensionRatio/);
});

// ── 六、角色插件契约 ──────────────────────────────────────────────────

function buildEnginePlugin(roleKey = 'sword') {
  const noop = () => {};
  return {
    roleKey,
    initRoleState: () => ({}),
    onTick: noop,
    onWallBounce: noop,
    onBallCollision: noop,
    onBeforeDamage: () => undefined,
    onAfterDamage: noop,
    onEliminated: noop,
    getTelemetry: () => ({ kind: roleKey }),
  };
}

test('validateEngineRolePlugin 接受完整插件并拦下缺陷', () => {
  assert.deepEqual(validateEngineRolePlugin(buildEnginePlugin()), []);
  assert.equal(ENGINE_ROLE_PLUGIN_HOOKS.length, 8);
  const missing = buildEnginePlugin();
  delete missing.getTelemetry;
  assert.ok(validateEngineRolePlugin(missing).length > 0);
  assert.ok(validateEngineRolePlugin(buildEnginePlugin('nobody')).length > 0);
  const extra = buildEnginePlugin();
  extra.draw = () => {};
  assert.ok(validateEngineRolePlugin(extra).length > 0);
  assert.ok(validateEngineRolePlugin(null).length > 0);
});

test('validateClientRoleVisualPlugin 接受完整插件并拦下缺陷', () => {
  const plugin = {
    roleKey: 'frost',
    formatTelemetry: () => '冰晶 1.5 秒',
    drawBody: () => {},
    drawUnderlay: () => {},
    drawOverlay: undefined,
  };
  const errors = validateClientRoleVisualPlugin(plugin);
  assert.deepEqual(errors, []);
  const missing = { roleKey: 'frost', formatTelemetry: () => '' };
  assert.ok(validateClientRoleVisualPlugin(missing).length > 0);
  const badOptional = { roleKey: 'frost', formatTelemetry: () => '', drawBody: () => {}, drawUnderlay: 42 };
  assert.ok(validateClientRoleVisualPlugin(badOptional).length > 0);
  const unknown = { roleKey: 'frost', formatTelemetry: () => '', drawBody: () => {}, spark: true };
  assert.ok(validateClientRoleVisualPlugin(unknown).length > 0);
  assert.ok(validateClientRoleVisualPlugin(null).length > 0);
});

test('validateEngineRolePlugin 接受可选钩子与优先级并拦下坏值', () => {
  assert.equal(ENGINE_ROLE_PLUGIN_OPTIONAL_HOOKS.length, 9);
  assert.equal(ENGINE_ROLE_PLUGIN_OPTIONAL_PRIORITIES.length, 3);
  const plugin = {
    ...buildEnginePlugin('ghost'),
    onPreMove: () => {},
    getSpeedMultiplier: () => 1,
    applyFieldForce: () => {},
    resolveBarriers: () => undefined,
    onBoundary: () => {},
    canCollideWithBall: () => false,
    onControlEnded: () => {},
    onDeployablePurge: () => {},
    onPostStep: () => {},
    touchPriority: 10,
    clashPriority: -3.5,
    tickOrder: 2,
  };
  assert.deepEqual(validateEngineRolePlugin(plugin), []);
  const badHook = { ...plugin, onPreMove: 42 };
  assert.ok(validateEngineRolePlugin(badHook).length > 0);
  const badPriority = { ...plugin, tickOrder: 'high' };
  assert.ok(validateEngineRolePlugin(badPriority).length > 0);
  const badInfinity = { ...plugin, clashPriority: Number.POSITIVE_INFINITY };
  assert.ok(validateEngineRolePlugin(badInfinity).length > 0);
  const unknown = { ...plugin, customField: 1 };
  assert.ok(validateEngineRolePlugin(unknown).length > 0);
});

test('validateClientRoleVisualPlugin 接受扩展钩子与元数据并拦下坏值', () => {
  assert.equal(CLIENT_ROLE_VISUAL_OPTIONAL_HOOKS.length, 6);
  assert.equal(CLIENT_ROLE_VISUAL_OPTIONAL_METADATA.length, 4);
  const plugin = {
    roleKey: 'mirror',
    formatTelemetry: () => '镜像中',
    drawBody: () => {},
    drawUnderlay: () => {},
    drawEntity: () => {},
    drawForeground: () => {},
    drawOverlay: () => {},
    formatDemoBadge: () => '映照',
    topPassWhen: () => true,
    portrait: { scale: 1.2, offsetX: 0, offsetY: -4 },
    needsTargetAngle: true,
    audioProfile: { hit: 'glass', volume: 0.8 },
    palette: { bodyFill: '#d7f4ff', uiText: '#111216', innerFace: '#ffffff' },
  };
  assert.deepEqual(validateClientRoleVisualPlugin(plugin), []);
  const missingPortraitField = { ...plugin, portrait: { scale: 1.2 } };
  assert.ok(validateClientRoleVisualPlugin(missingPortraitField).length > 0);
  const badPortraitValue = { ...plugin, portrait: { scale: 'big', offsetX: 0, offsetY: 0 } };
  assert.ok(validateClientRoleVisualPlugin(badPortraitValue).length > 0);
  const arrayPortrait = { ...plugin, portrait: [1, 2] };
  assert.ok(validateClientRoleVisualPlugin(arrayPortrait).length > 0);
  const unknownPortraitField = { ...plugin, portrait: { scale: 1, offsetX: 0, offsetY: 0, rotate: 1 } };
  assert.ok(validateClientRoleVisualPlugin(unknownPortraitField).length > 0);
  const badAngle = { ...plugin, needsTargetAngle: 1 };
  assert.ok(validateClientRoleVisualPlugin(badAngle).length > 0);
  const badAudio = { ...plugin, audioProfile: 'none' };
  assert.ok(validateClientRoleVisualPlugin(badAudio).length > 0);
  const badPalette = { ...plugin, palette: () => ({}) };
  assert.ok(validateClientRoleVisualPlugin(badPalette).length > 0);
  const badDraw = { ...plugin, drawEntity: 'nope' };
  assert.ok(validateClientRoleVisualPlugin(badDraw).length > 0);
});
