// 27 角色唯一静态元数据表（Stage 2.0 冻结契约）。
// 初始数据取自原版实现，后续平衡调整同步更新本表、技能插件及测试。
// - key / name / hp / description：原 13 角色取自 src/config/roster.js（数组下标即 legacyId），
//   扩展 12 角色取自 src/config/expansion.js（ID 13～24）。
// - color：原版 config/roster.js 的 colors 数组按下标映射（0～12 号角色自身无 color 字段；
//   13～24 号角色取 expansion 内自带 color）。该色是 picker / HUD / 图鉴使用的统一角色色，
//   球体内部派生填充色与可读性文字色归前端 palette 层，严禁录入本表。
// - specialty：原 13 角色取自 src/render/preview.js 的 specialties 表（[技能, 风格, 触发]），
//   扩展 12 角色取 expansion 内自带 specialty。
// - mirrorTag：与 src/skills/expansion/mirror.js 的镜像复刻 5 桶 + none 逐一对齐
//   （按 legacyId）：restore = [1, 4, 12, 22]（复刻时恢复自身生命）、shield = [3, 16]
//   （复刻时获得护盾）、slow = [5, 7, 14, 17]（复刻时减速目标）、reverse = [8, 9, 18]
//   （复刻时反转目标方向）、glass = [6, 10, 11, 15, 20, 23, 24]（复刻时射出玻璃碎片）、
//   none = 其余角色（无复刻效果）。
// 本表禁止出现派生视觉色（bodyFill / uiText 等）与展示文案拼装。

/** 镜像复刻桶枚举（与 src/skills/expansion/mirror.js 的五桶 + none 一一对应）。 */
export const MIRROR_TAGS = Object.freeze(['restore', 'shield', 'slow', 'reverse', 'glass', 'none']);

const ROLE_LIST = [
  {
    key: 'sword',
    legacyId: 0,
    name: '剑客',
    hp: 105,
    color: 'white',
    mirrorTag: 'none',
    specialty: ['蓄势斩', '先手爆发', '撞墙强化'],
    description:
      '优先出刀，初始攻击 1，每次撞墙 +4，每连续撞墙 4 次再额外 +1，出刀后重置。撞墙 5 次换菜刀，额外削掉最多 4 点护盾。10 次换太刀，对目标附近 160 范围内的其他敌人造成 7 点剑气伤害。15 次换光剑，剑气范围扩大至 300，伤害提升至 14。',
  },
  {
    key: 'vampire',
    legacyId: 1,
    name: '吸血鬼',
    hp: 86,
    color: '#ff3449',
    mirrorTag: 'restore',
    specialty: ['血之契约', '持续吸血', '接触触发'],
    description:
      '咬住对手 3 秒，每次撞墙延长下次吸血 1 秒。立即吸血 1 点，之后每秒吸血，每满 3 秒单次吸血量 +1。实际伤害等量回血，溢出治疗存入血库，最多 6 点，下次咬住时优先用血库补血。',
  },
  {
    key: 'portal',
    legacyId: 2,
    name: '时空使',
    hp: 102,
    color: '#ba77ff',
    mirrorTag: 'none',
    specialty: ['双门共鸣', '空间封锁', '每 3 秒布门'],
    description:
      '每 3 秒留下一个传送门，最多 8 个。再次进入自己的门，随机传送到另一个门，两门间产生持续 2 秒的光束，每名敌人每束只受一次 14 点伤害。敌人擦过的门会亮起共鸣光环，光束每连接一个共鸣门就额外造成 3 点伤害并消耗共鸣。',
  },
  {
    key: 'shield',
    legacyId: 3,
    name: '壁垒',
    hp: 100,
    color: '#ff943a',
    mirrorTag: 'shield',
    specialty: ['反击壁垒', '防守反伤', '撞墙生成护盾'],
    description:
      '撞墙获得 2 点护盾，上限 16。撞墙后 0.36 秒内首次用盾格挡至少 2 点技能伤害时，先减免 2 点。盾击消耗一半护盾（向上取整），造成 11 加消耗量的伤害。被击破且存活时反伤 8，每多挡一次再加 1，最高 11。距离超过 120 时反伤降至 75%。',
  },
  {
    key: 'garden',
    legacyId: 4,
    name: '荆棘师',
    hp: 106,
    color: '#63ed91',
    mirrorTag: 'restore',
    specialty: ['荆棘绽放', '陷阱治疗', '4 秒播种'],
    description:
      '每行动 4 秒播下一颗种子，0.75 秒后成熟，最多保留 6 株。敌人触碰后受到 9 点伤害，荆棘消失，自身回血 2 点。存活 6 秒后开花，触发半径从 63 扩至 77，伤害升至 12，回血升至 3。',
  },
  {
    key: 'frost',
    legacyId: 5,
    name: '霜法师',
    hp: 99,
    color: '#56caff',
    mirrorTag: 'slow',
    specialty: ['寒霜破碎', '减速冰冻', '3 层冻结'],
    description:
      '约每 4.29 秒预判最近敌人的位置，发射直线弹射冰晶，被吸附时蓄力速度降至 1/8。每层寒气减速 7%，击退除外。满 3 层清空寒气，冻结 1.5 秒，解冻时受到 31 点碎冰伤害。被撞碎则提前解冻，额外受到 7 点伤害。碎冰时若生命不超过 60，再追加 1 点。',
  },
  {
    key: 'lightning',
    legacyId: 6,
    name: '雷鸣者',
    hp: 97,
    color: '#ffe435',
    mirrorTag: 'glass',
    specialty: ['连锁雷暴', '传导爆发', '7.5 秒雷击'],
    description:
      '每 7.5 秒预判落雷，金圈预警 0.45 秒。圈内无人则落空，否则劈中最靠近圈心的敌人，造成 14 点伤害并附着电火花。每跳只能传到 245 像素内的新目标，造成 10 点伤害。雷击额外造成目标护盾值 3/8 的伤害。前 1.5 秒电火花只附着，金色电环变橙后撞墙引爆造成 8 点伤害。满 3.5 秒自动引爆造成 6 点伤害。撞到未带电的其他敌人可转移火花，倒计时不重置。',
  },
  {
    key: 'charm',
    legacyId: 7,
    name: '魅心使',
    hp: 104,
    color: '#ff78be',
    mirrorTag: 'slow',
    specialty: ['心碎追逐', '魅惑控制', '7.5 秒爱心'],
    description:
      '每 7.5 秒射出一颗可弹墙的爱心，直飞 2.5 秒。首个被击中的可魅惑敌人会以 1.35 倍速度追逐自己 2.5 秒。追上时心碎，造成 22 点伤害并打断吸血或盾击。剑客依旧先手，受魅惑时刀伤降低 35%。若未追上，原地留下 6 秒心结，敌人离开再踏入时会被再次魅惑 1.2 秒。心碎额外造成目标护盾值 60% 的伤害。',
  },
  {
    key: 'gravity',
    legacyId: 8,
    name: '引力使',
    hp: 100,
    color: '#c4d3fa',
    mirrorTag: 'reverse',
    specialty: ['黑洞坍缩', '引力牵制', '9 秒召唤'],
    description:
      '每 9 秒在最近敌人附近生成黑洞，牵引半径 210 内的敌人，1.5 秒后坍缩。距中心越近伤害越高（5～24）。敌人在核心 65 范围内合计每停留 0.2 秒，坍缩伤害 +1，最多 +4。额外造成目标护盾值 80% 的伤害。吞噬附近的荆棘和传送门。解冻和心碎分别缩短 0.5 和 1.75 秒等待时间。',
  },
  {
    key: 'wind',
    legacyId: 9,
    name: '御风使',
    hp: 100,
    color: '#35f6e4',
    mirrorTag: 'reverse',
    specialty: ['风轨冲击', '击退追伤', '3 秒布轨'],
    description:
      '移动留下约 1.8 秒的风轨。冷却 3 秒后风轨亮起，敌人踩中就从当地爆发环形阵风。若一直无人触发，满 6 秒从自身释放。风环半径最多 300 像素，且不超过场地对角线的 42%。以 2.5 倍速度击退，0.5 秒内撞墙会追加伤害。首个目标受到 9 点伤害，撞墙再受 9 点。后续目标受到 2 点，撞墙再受 2 点。命中额外造成护盾值的 80%（首个）或 25%（其余）。',
  },
  {
    key: 'rock',
    legacyId: 10,
    name: '岩铸者',
    hp: 100,
    color: '#d39b69',
    mirrorTag: 'glass',
    specialty: ['地裂陨击', '预判范围', '8 秒落岩'],
    description:
      '每 8 秒预判最近敌人的落点，0.55 秒后落下巨石。半径 65 内造成 18 点伤害，外围至 165 造成 12 点伤害，额外造成目标护盾值 60% 的伤害。砸毁附近传送门，留下 6 秒地裂，敌人离开后重新踩入触发一次 7 点余震。',
  },
  {
    key: 'magnet',
    legacyId: 11,
    name: '磁刃师',
    hp: 99,
    color: '#b3b9c2',
    mirrorTag: 'glass',
    specialty: ['磁刃回旋', '直线折返', '6.5 秒出刃'],
    description:
      '每 6.5 秒向最近的敌人掷出直飞磁刃，去程速度 1440 像素/秒，折返时以 1680 像素/秒直飞，并在折返瞬间稍微预判主人的移动方向（幅度随机），去程 12 点伤害，折返 5 点伤害，每段对每名敌人只命中一次。回程每命中一名不同敌人触发磁锁，冷却减少 1 秒。成功接住磁刃再减 1.5 秒，两项可叠加，冷却最低为 0。磁刃可割除荆棘，额外造成目标护盾值 95% 的伤害。进入黑洞后减速，靠近核心时提前折返。',
  },
  {
    key: 'time',
    legacyId: 12,
    name: '时序师',
    hp: 101,
    color: '#ffbf38',
    mirrorTag: 'restore',
    specialty: ['时印回溯', '回溯治疗', '2 秒回溯'],
    description:
      '每 6.25 秒在场地中段随机布一条横线或竖线，预热 0.2 秒后维持 3 秒。首个触线敌人留下时印，2 秒后目标回到标记位置并恢复原方向。根据位移造成 9～21 点伤害，额外造成目标护盾值 85% 的伤害。回溯时，时序师若仍存活，恢复自己在这 2 秒内损失的全部生命。目标期间净损失的生命会再结算一次，最多 5 点。回溯打断吸血与击退，清除期间新开的传送门及未成熟的新种子。',
  },
  {
    key: 'ember',
    legacyId: 13,
    name: '焚天者',
    hp: 117,
    color: '#ff542b',
    mirrorTag: 'none',
    specialty: ['熔火回环', '火径封锁', '火径保留 5 秒'],
    description:
      '每 0.1 秒留下一段火焰，踩火受 7 点伤害，同一目标间隔 1.1 秒。火径交叉形成闭环时，圈内敌人再受 15 点伤害，燃尽这一圈。',
  },
  {
    key: 'hive',
    legacyId: 14,
    name: '蜂群女王',
    hp: 88,
    color: '#ffad18',
    mirrorTag: 'slow',
    specialty: ['蜂群散射', '蜂群减速', '3.5 秒孵化'],
    description:
      '每 3.5 秒扇形放出 3 只工蜂，直线飞行最多 5.5 秒，撞墙反弹。孵化时若有至少 3 名存活敌人，改为 4 只并获得 3 点护盾（上限 8 点）。接触敌人蜇伤 4 点后死亡，高速迎面撞击可直接撞死蜜蜂。蜂蜜保留 2.5 秒，半径 42 像素内减速 35%。',
  },
  {
    key: 'mirror',
    legacyId: 15,
    name: '镜像师',
    hp: 102,
    color: '#d7f4ff',
    mirrorTag: 'glass',
    specialty: ['碎镜复刻', '换位反制', '6 秒映照'],
    description:
      '每 6 秒生成中心对称的镜像，持续 4 秒。映照最近命中自己的技能，返还部分伤害并复刻部分效果。镜像存在时首次成功换位前，每次受技能伤害有 40% 概率换位并减伤一半。镜像被撞碎或到期时射出 8 枚碎片。',
  },
  {
    key: 'dice',
    legacyId: 16,
    name: '赌徒',
    hp: 101,
    color: '#ff81f5',
    mirrorTag: 'shield',
    specialty: ['命运骰盅', '随机爆发', '5 秒掷骰'],
    description:
      '1 点自损 3，2 点回血 9，3 点获盾 11，4 点发射四弹，每弹 12 点，5 点射出弹墙吸血骰，2 秒内命中才偷取 17 血，6 点投下六枚爆骰，前两枚预判落点，每枚 10 点。连出相同点数效果翻倍，三连额外先获 15 盾，弹射 28 枚金币（每枚 4 点），再向每名敌人发射三轮直线弹射金币（每枚 5 点）。',
  },
  {
    key: 'plague',
    legacyId: 17,
    name: '瘟疫使',
    hp: 109,
    color: '#b2ff31',
    mirrorTag: 'slow',
    specialty: ['疫株突变', '接触传染', '5.5 秒播毒'],
    description:
      '每 5.5 秒布下三团毒雾，一团预判落点，两团随机。0.55 秒后成形，持续 3 秒。进入毒雾的敌人感染 5 秒，每秒扣 3 血。接触其他敌人会传播。至少两人感染时发生变异，每秒伤害升至 4 点。',
  },
  {
    key: 'tide',
    legacyId: 18,
    name: '潮汐师',
    hp: 115,
    color: '#4688ff',
    mirrorTag: 'reverse',
    specialty: ['撞墙起浪', '浪头冲击', '踏浪加速'],
    description:
      '每次撞墙，从碰撞处向对面推出一道宽 190 像素的浪花。每道浪对首个敌人造成 9 点伤害，其余各 4 点，并将敌人冲偏。自身触浪提速 55%，持续 0.5 秒。',
  },
  {
    key: 'puppet',
    legacyId: 19,
    name: '傀儡师',
    hp: 106,
    color: '#ad5bff',
    mirrorTag: 'none',
    specialty: ['断弦操偶', '伤害传导', '5 秒扫弦'],
    description:
      '每 5 秒从随机角度向两侧甩出长 435 像素的丝线，随机顺逆时针扫一圈。1.5 秒内扫到两人就相连，只扫到一人则与自己相连。牵线持续 4 秒，一方受伤时另一方额外承受 40% 伤害，向上取整。距离过远时断线，双方各受 14 点伤害。连接自己时只向敌人传伤。弦线自然消失时对敌人造成 10 点伤害。',
  },
  {
    key: 'split',
    legacyId: 20,
    name: '分裂者',
    hp: 107,
    color: '#fff0ca',
    mirrorTag: 'glass',
    specialty: ['细胞裂变', '分身围攻', '生命 75% / 40%'],
    description:
      '每 3.7 秒本体与子球射出可反弹的飞胞，分别造成 7 和 3 点伤害。发射时若有至少 3 名存活敌人，本体额外发射 1 枚飞胞。生命降到 75% 和 40% 时，各分出两颗携带本体生命的小球。子球独立弹射，撞敌扣 5 血并损失 1 血。6 秒后融合返还余血，本体倒下时可由存活子球接替。',
  },
  {
    key: 'rage',
    legacyId: 21,
    name: '狂战士',
    hp: 95,
    color: '#dc3654',
    mirrorTag: 'none',
    specialty: ['绝境狂怒', '残血反杀', '濒死触发'],
    description:
      '每 4.33 秒冲向最近的敌人。失血越多移动越快，碰撞追加 5～12 点伤害。生命低于 35% 时，狂击回复实际伤害的 30%（向上取整，最多 3 点）。首次遭受致命伤时保留 1 血，获得 3 秒无敌并冲向最近敌人。',
  },
  {
    key: 'brew',
    legacyId: 22,
    name: '炼金术士',
    hp: 101,
    color: '#ffe29e',
    mirrorTag: 'restore',
    specialty: ['三色炼成', '药剂反应', '每 2.5 秒投药'],
    description:
      '依次投出红、蓝、金药，出手时预判落点，落地溅射 3 点伤害。药剂留场 12.5 秒，新药吸附 205 范围内最近的异色药剂（大场地最多 300），红蓝造成爆炸，蓝金冻结并造成伤害，金红吸取生命。',
  },
  {
    key: 'builder',
    legacyId: 23,
    name: '建筑师',
    hp: 120,
    color: '#3971ff',
    mirrorTag: 'glass',
    specialty: ['围城工事', '重塑战场', '每 5 秒建墙'],
    description:
      '沿路径建造一道短墙，自身可穿过。敌人碰墙反弹并受 10 点伤害，第三次碰撞碎裂，周围敌人受 10 点伤害。四墙集齐向中央收拢，收拢时每道墙对同一目标只造成一次碰撞伤害，最终爆破造成 14 点伤害。',
  },
  {
    key: 'ghost',
    legacyId: 24,
    name: '幽灵',
    hp: 108,
    color: '#b1ffef',
    mirrorTag: 'glass',
    specialty: ['灵界穿行', '穿墙突袭', '6 秒虚化'],
    description:
      '每 6 秒虚化 2.5 秒，可穿过敌人和边界，从对侧现身。每轮穿过首个敌人造成 6 点伤害，后续敌人各受 5 点伤害，每个目标每轮一次。现形时向最近敌人射出直飞灵火，撞墙反弹，命中造成 13 点伤害。',
  },
  {
    key: 'hunter',
    legacyId: 25,
    name: '深渊猎手',
    hp: 103,
    color: '#104e95',
    mirrorTag: 'restore',
    specialty: ['潜水追猎', '破浪撕咬', '血腥盛宴'],
    description: '每 8 秒潜水 2 秒，期间无敌并避开直接碰撞，加速追踪生命比例最低的敌人。跃出时撕咬近处的猎物造成 7 点伤害，随后 3 秒每秒流血 3 点。低于 25% 生命时咬伤翻倍，猎杀成功立即再次潜水。',
  },
  {
    key: 'amber',
    legacyId: 26,
    name: '琥珀收藏家',
    hp: 155,
    color: '#dc8718',
    mirrorTag: 'glass',
    specialty: ['万物收藏', '活体标本', '典藏共鸣'],
    description: '每 5 秒生成一块琥珀，朝随机方向飘浮，碰到场边弹回。空晶碰到敌方飞行道具就收藏起来，自身撞碎后朝最近敌人的方向直线释放藏品或 8 点伤害的碎片。空晶触敌会封住目标 1.2 秒，破裂造成 8 点伤害。集齐 3 块依次引爆。',
  },
  {
    key: 'stitch',
    legacyId: 27,
    name: '缝魂师',
    hp: 106,
    color: '#6e2cb8',
    mirrorTag: 'glass',
    specialty: ['缝魂针线', '切割战场', '3 秒掷针'],
    description: '每隔 3 秒向墙壁射出一枚缝魂针，飞行命中造成 5 点伤害，最多钉住 4 枚。相邻两枚针之间生成暗紫色丝线，丝线随缝魂师移动实时牵引变角，敌人穿过丝线受到 2 点伤害。',
  },
  {
    key: 'gladiator',
    legacyId: 28,
    name: '角斗士',
    hp: 112,
    color: '#dfe6f0',
    mirrorTag: 'reverse',
    specialty: ['旋风投掷', '抓取砸墙', '5 秒姿态'],
    description: '每隔 5 秒进入抓取姿态并自动朝最近小球方向直线冲锋（非追踪必中），接触敌人后将其抓住并绕自身高速旋转两圈，沿切线方向猛力甩出造成 6 点伤害。被甩目标撞墙追加 12 点伤害，砸中其他小球时双方同时受到 10 点伤害。',
  },
  {
    key: 'parasite',
    legacyId: 29,
    name: '寄生体',
    hp: 98,
    color: '#39ff6a',
    mirrorTag: 'restore',
    specialty: ['寄生进化', '窃取回复', '破体幼虫'],
    description: '接触敌人时植入寄生虫，窃取宿主 40% 治疗与 50% 新增护盾。宿主释放技能会加速寄生虫成长。5 秒成熟后破体而出造成 16 点伤害，沿随机方向弹射出一只脱离母体、弹墙游走的幼虫，撞上敌人造成 4 点伤害并再次寄生一次（二次寄生体破体后不再孵化新幼虫）。',
  },
  {
    key: 'origami',
    legacyId: 30,
    name: '折纸师',
    hp: 104,
    color: '#f2eee6',
    mirrorTag: 'reverse',
    specialty: ['空间折痕', '镜像挤压', '三折撕裂'],
    description: '每隔 7 秒在场地生成一条折痕，预警 1 秒后将一侧的敌人与飞行道具沿折痕镜像翻转。被折到一起的敌人受到 14 点挤压伤害（孤立贴折受 8 点）。连续折叠三次后展开纸张，所有折痕同时撕裂造成 12 点伤害。',
  },
  {
    key: 'bomber',
    legacyId: 31,
    name: '爆破手',
    hp: 104,
    color: '#e8243c',
    mirrorTag: 'glass',
    specialty: ['击鼓传花', '定时炸弹', '6 秒装弹'],
    description: '每隔 6 秒自身携带一颗 6.5 秒定时炸弹（本次引爆后才重新进入冷却）。带弹者略微加速，碰撞其他球时炸弹立即转移给对方且倒计时不重置，每传递一次伤害 +5。读秒归零时在当前持有者位置剧烈引爆，对敌方持有者造成基础 20 点伤害（在自己身上引爆自身仅受 25% 伤害），波及周围敌人造成基础 14 点范围伤害。',
  },
  {
    key: 'chest',
    legacyId: 32,
    name: '拟态箱',
    hp: 108,
    color: '#d4a238',
    mirrorTag: 'shield',
    specialty: ['真假宝箱', '随机赌博', '3 秒刷箱'],
    description: '每隔 3 秒在场地随机位置生成一只神秘宝箱（最多 5 只），外表一致但随机为真宝（触碰回血 5 点并获 3 点护盾）或拟态怪（敌人触碰被咬伤 15 点并弹飞）。敌我皆可撞开，拟态箱本体撞到拟态怪会将其激怒，沿随机方向弹射为移动咬人箱，咬伤首个敌人 17 点。',
  },
  {
    key: 'bubble',
    legacyId: 33,
    name: '泡泡师',
    hp: 100,
    color: '#ff94d4',
    mirrorTag: 'slow',
    specialty: ['漂浮包裹', '合并大泡', '4.5 秒吹泡'],
    description: '每隔 4.5 秒朝随机方向吹出 2 个慢漂轻弹的肥皂泡。敌人撞入会被包裹慢漂 2 秒，受击或被飞弹戳破时炸裂造成 8 点范围水花伤害。两个泡泡在空中相遇会融合成巨型泡泡，破裂时范围与伤害双倍（16 点）。',
  },
  {
    key: 'mimic',
    legacyId: 34,
    name: '模仿者',
    hp: 102,
    color: '#c299ff',
    mirrorTag: 'glass',
    specialty: ['百变偷师', '随机变身', '技能真复刻'],
    description: '未变身时碰撞敌人立即变为对方外观、武器并复刻完整技能（同时显示对方技能冷却）；单次形态持续 13.5 秒，变身期间未到时间接触其他小球不会换形，需满时且至少释放一次技能后才会再次变身；放出的弹体与召唤物会自动变色以便区分；开局 2 秒未触敌或形态到期时随机变身为其他角色。每次切换为不同形态获得 3 点护盾（上限 9 点）。',
  },
  {
    key: 'referee',
    legacyId: 35,
    name: '裁判',
    hp: 104,
    color: '#e6c84f',
    mirrorTag: 'reverse',
    specialty: ['随机禁令', '黄牌警告', '红牌罚下'],
    description: '吹哨颁布一条随机全场禁令（禁止撞墙 / 禁止放技能 / 禁止碰人），持续 10 秒，结束后冷却 7 秒再次吹哨。敌人违反当前禁令即吃 1 张黄牌，叠满 2 张黄牌立刻亮红牌造成 16 点伤害并罚入禁闭红框定身 1.5 秒。',
  },
  {
    key: 'angler',
    legacyId: 36,
    name: '垂钓者',
    hp: 106,
    color: '#2e86ab',
    mirrorTag: 'slow',
    specialty: ['随机抛竿', '咬钩猛拽', '空军钓奇物'],
    description: '每隔 1.25 秒朝场地随机位置甩出浮漂鱼钩，漂浮 2.5 秒，同时只有一枚。敌人撞上鱼钩立即咬钩，被鱼线猛力拽向垂钓者并受 13 点甩竿重击；若无人咬钩，收竿时随机钓起膨胀河豚（鼓气 0.5 秒后大范围爆炸，14 点伤害）、锦鲤（回血 10 点）或破靴子（弹墙飞出砸伤 11 点；飞向敌人附近的概率从 50% 起，每落空一只加 25%，砸中后重置）。',
  },
  {
    key: 'shade',
    legacyId: 37,
    name: '噬影者',
    hp: 104,
    color: '#5c3599',
    mirrorTag: 'glass',
    specialty: ['实体影子', '踩影背刺', '影尾拉长'],
    description: '场上每个敌人身后都会拖出延迟 0.8 秒的实体暗影长尾，噬影者撞中敌人影子即可隔空对本体触发 9 点暗影背刺。噬影者自身也会拖出 0.8 秒影子，踩中的敌人受 3 点伤害，且其影子拉长至 1.6 秒延迟持续 4 秒，期间暗影背刺额外 +2 伤害（共 11 点）。',
  },
  {
    key: 'lux',
    legacyId: 38,
    name: '折光师',
    hp: 102,
    color: '#f5df8c',
    mirrorTag: 'glass',
    specialty: ['几何折光', '四次镜反', '越折越痛'],
    description: '每隔 4.5 秒朝随机方向射出一道金色圣光射线，碰墙后真实镜面反射 4 次折出完整几何光轨。预警 0.45 秒后整条光轨同时爆亮灼烧路径上的敌人，且每反射一次伤害递增（7 → 10 → 13 → 16）。',
  },
  {
    key: 'tetro',
    legacyId: 39,
    name: '方块师',
    hp: 100,
    color: '#00c2ff',
    mirrorTag: 'glass',
    specialty: ['随机落块', '半空翻转', '触底消散'],
    description: '每 3 秒从场地顶端落下 3～5 个随机形状的方块，落在哪一列、朝哪个方向都随机。每块落下前 0.4 秒亮起光柱预警，半空中随机翻转一次。砸中敌人造成 8 点伤害并向下压，每块对同一敌人只砸一次。触底后直接消失，不留障碍。',
  },
  {
    key: 'sweeper',
    legacyId: 40,
    name: '扫雷师',
    hp: 106,
    color: '#8fa3b5',
    mirrorTag: 'reverse',
    specialty: ['随机雷区', '踩格翻雷', '连锁殉爆'],
    description: '把全场铺成雷区，随机埋雷，开局时各球脚下及周围无雷。任何球滚过都会翻开格子，数字表示周围地雷数，空白格连片展开。踩中地雷爆炸，附近敌人受 8 点伤害，自己被波及受 1 点。相邻地雷各有一半概率殉爆。每局持续 9 秒或雷尽为止，3 秒后重新布雷。',
  },
  {
    key: 'firework',
    legacyId: 41,
    name: '烟花师',
    hp: 102,
    color: '#ff4fd8',
    mirrorTag: 'glass',
    specialty: ['随机绽放', '四种花型', '哑弹埋伏'],
    description: '每 2.5 秒朝随机方向打出 1～3 枚烟花，飞行距离随机，撞墙反弹，撞到敌人提前炸开。谁也没打中的话，下一轮有一枚飞向敌人附近的概率加两成半，打中后重置。花型随机：圆环、十字、螺旋或哑弹。火花每颗造成 5 点伤害，同一朵最多命中同一敌人 3 次。哑弹留在地上 7 秒，谁碰到谁引爆，附近敌人受 14 点伤害，自己受 7 点。',
  },
  {
    key: 'snake',
    legacyId: 42,
    name: '贪吃蛇',
    hp: 110,
    color: '#2fa84f',
    mirrorTag: 'slow',
    specialty: ['吃豆变长', '撞身受伤', '断尾成豆'],
    description: '场上不断随机刷出豆子，吃一颗身后就长出一节身体，开局 6 节，长度没有上限。敌人撞到身体受 15 点伤害，身体每长 2 节再多 1 点；被撞的那一节之后全部断掉，散成豆子落一地，可以再吃回来。身体不挡自己。',
  },
  {
    key: 'cue',
    legacyId: 43,
    name: '台球手',
    hp: 102,
    color: '#14806a',
    mirrorTag: 'glass',
    specialty: ['前方摆球', '母球开花', '黑八重击'],
    description: '每 3.75 秒在自己前进方向的前方摆出 6 颗彩球，远近随机，一定有一颗黑 8，其余号码随机；前方没有空地就等有空地再摆。自己就是母球，撞上去彩球四散，碰墙、碰障碍、互相碰撞都会反弹。滚得够快的彩球打中敌人就离场，号码就是伤害，黑 8 最高。弹回来的球撞到自己没有伤害。',
  },
  {
    key: 'paint',
    legacyId: 44,
    name: '涂鸦师',
    hp: 104,
    color: '#ff6f61',
    mirrorTag: 'slow',
    specialty: ['随机泼彩', '颜料减速', '涂满风干'],
    description: '每 2 秒朝随机方向泼出 2～4 团颜料，落点附近的敌人受 9 点伤害，地上留下色块。自己踩颜料加速 30%，敌人踩上去减速 35%，走出来还会留下脚印。涂满场地约三分之一后全场风干，还站在颜料上的敌人受 22 点伤害，颜料清空重来。',
  },
  {
    key: 'chef',
    legacyId: 45,
    name: '厨师',
    hp: 108,
    color: '#ffc48a',
    mirrorTag: 'restore',
    specialty: ['随机食材', '三样开锅', '黑暗料理'],
    description: '场上随机掉落辣椒、鱼和蘑菇，捡满三样就开锅。三样相同出大餐，朝全场连喷四轮火，火碰墙反弹，每团 7 点，同一道菜最多命中同一敌人 3 次。乱搭是黑暗料理，结果随机：回 14 点血、加 8 点护盾、喷一轮火，或者炸锅，附近敌人受 20 点伤害，自己受 3 点。',
  },
  {
    key: 'drum',
    legacyId: 46,
    name: '鼓手',
    hp: 104,
    color: '#b03a86',
    mirrorTag: 'reverse',
    specialty: ['随机声波', '连拍加速', '打空乱拍'],
    description: '每 1.4 秒敲一拍，在三个随机位置震出声波，大小也随机，扩散前有亮圈预警。同一拍对同一敌人只伤一次，每次 7 点。这一拍打中人，下一拍就提前 0.15 秒，最多连加 5 次；谁也没打中就乱了拍子，节奏从头再来，但接下来每打空一拍，有一圈落在敌人附近的概率就加两成半，打中后重置。',
  },
  {
    key: 'snow',
    legacyId: 47,
    name: '雪球',
    hp: 104,
    color: '#8ec5ff',
    mirrorTag: 'slow',
    specialty: ['越滚越大', '撞飞碾压', '散雪减速'],
    description: '一路滚一路长大，最大 10 级，越大跑得越快、雪壳越宽。雪壳碰到敌人造成 3 点伤害，每级再加 0.6 点，并把人往随机偏转的方向撞飞，撞上墙再受 2 点。撞一次掉一半雪，散成三堆落在附近随机位置，敌人踩上去减速，自己滚过去能捡回来。挨打时雪壳挡下一半伤害，每挡 1 点掉 1 级。',
  },
  {
    key: 'weather',
    legacyId: 48,
    name: '天气师',
    hp: 108,
    color: '#7c8cf8',
    mirrorTag: 'restore',
    specialty: ['随机变天', '全场影响', '愈发极端'],
    description: '每 5 秒随机换一次全场天气，不会连着两次相同，换得越多越极端，每换 4 次伤害再加 1 点。暴雨让敌人减速并落下冰雹，每颗 3 点；大风朝随机方向吹偏敌人，落叶打中 3 点；雷雨在随机位置落雷，有亮圈预警，每道 6 点；彩虹每半秒给自己回血；顺风让自己的速度变为 1.9 倍，越极端越快，最高 2.4 倍，撞人造成 8 点伤害。',
  },
  {
    key: 'train',
    legacyId: 49,
    name: '火车司机',
    hp: 104,
    color: '#d9483b',
    mirrorTag: 'reverse',
    specialty: ['随机铺轨', '越挂越长', '顺风搭车'],
    description: '每 3.75 秒在场上铺一条随机弯曲的铁轨，亮起 0.8 秒后火车呼啸而过，撞到的敌人受 16 点伤害并顺着车头方向飞出去，撞上墙再受 2 点。火车从 3 节开始，每发一趟多挂一节，最多 10 节。自己碰到火车会搭顺风车，加速六成并获得 4 点护盾，每趟一次。',
  },
  {
    key: 'cat',
    legacyId: 50,
    name: '猫奴',
    hp: 106,
    color: '#f2a65a',
    mirrorTag: 'restore',
    specialty: ['随心乱逛', '踩醒炸毛', '撸猫回血'],
    description: '场上养了一只猫，去哪、做什么全看心情：闲逛、睡觉、炸毛乱窜或推花瓶。敌人碰到猫被挠 14 点，炸毛时 17 点，踩醒睡着的猫会让它当场炸毛。花瓶碎成 10 片随机飞散，每片 7 点。自己碰到猫算撸猫，回 6 点血，但有两成概率反被挠 2 点。',
  },
  {
    key: 'doll',
    legacyId: 51,
    name: '套娃',
    hp: 112,
    color: '#e0457b',
    mirrorTag: 'glass',
    specialty: ['掉血脱壳', '越小越快', '随机滚娃'],
    description: '一共四层，每掉四分之一血就脱一层壳。脱下的两半壳朝随机方向滚走，撞到敌人碎开，造成 12 点伤害。每少一层，自己变小，速度快 14%，多 8% 概率闪开攻击。每 3 秒滚出小娃娃，每个 5 点伤害，层数越少滚得越多，最多一次 4 个。',
  },
  {
    key: 'frog',
    legacyId: 52,
    name: '跳跳蛙',
    hp: 102,
    color: '#7ac943',
    mirrorTag: 'reverse',
    specialty: ['随机起跳', '落地水花', '荷叶连跳'],
    description: '每 2 秒朝随机方向起跳，在空中谁也碰不到，跳多远随机。落地震开一圈水花，附近敌人受 17 点伤害，并在原地留下一片荷叶，最多 6 片。自己踩到荷叶立刻再跳一次，每连跳一次水花多 2 点伤害，最多多 8 点。',
  },
  {
    key: 'spider',
    legacyId: 53,
    name: '蜘蛛',
    hp: 104,
    color: '#8a7f9c',
    mirrorTag: 'slow',
    specialty: ['撞墙拉丝', '黏住减速', '围圈收网'],
    description: '每次撞墙都从上一个撞墙点拉一根丝，最多 9 根。敌人碰到丝受 2 点伤害并减速，每根丝被碰 5 次就断。几根丝围成一圈，0.5 秒后收网，网里的敌人受 20 点伤害并减速更久。没断的丝会一直留在场上。',
  },
];
// 深冻结：条目与其 specialty 数组均不可变。
for (const meta of ROLE_LIST) {
  Object.freeze(meta.specialty);
  Object.freeze(meta);
}
const ROLE_CATALOG = Object.freeze(ROLE_LIST);

/** 按 legacyId（原版数组下标 0..26）排序的 27 角色唯一静态元数据表。 */
export { ROLE_CATALOG };

const ROLE_BY_KEY = Object.freeze(
  Object.fromEntries(ROLE_CATALOG.map((meta) => [meta.key, meta])),
);

const ROLE_BY_LEGACY_ID = Object.freeze(
  Object.fromEntries(ROLE_CATALOG.map((meta) => [String(meta.legacyId), meta])),
);

/**
 * 按 key 或 legacyId 查询角色元数据。
 * @param {string|number} keyOrLegacyId 角色 key（如 'sword'）或原版数组下标（0..26）。
 * @returns {object|undefined} 角色元数据；未知输入返回 undefined。
 */
function getRoleMeta(keyOrLegacyId) {
  if (typeof keyOrLegacyId === 'number') return ROLE_BY_LEGACY_ID[String(keyOrLegacyId)];
  return ROLE_BY_KEY[keyOrLegacyId];
}

// 仅供场景使用，不加入可选角色或对战座位白名单。
export const TRAINING_DUMMY = Object.freeze({ key: 'dummy', hp: 100, name: '木桩', color: '#ffffff' });

export { ROLE_BY_KEY, ROLE_BY_LEGACY_ID, getRoleMeta };
