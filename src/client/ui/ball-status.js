// 血量卡上的状态标签：护盾、无敌等增益在前，控制与减益在后。
import { TICK_HZ } from '../../config/constants.js';
import { ROLE_BY_KEY } from '../../config/catalog.js';

const GOOD = '#8ff0b0';
const BAD = '#ff8f8f';
const SHIELD = '#ffd888';
const FORM = '#d699ff';

/** 每 tick 都在续期的状态（如暴雨减速）剩余时间恒定，短于此值时只写名称。 */
const BRIEF_TICKS = 12;

const TIMED = [
  ['invulnerableTicks', '无敌', '#ffdb39'],
  ['phasedTicks', '虚化', GOOD],
  ['hasteTicks', '疾速', GOOD],
  ['powerTicks', '强攻', GOOD],
  ['surfTicks', '踏浪', GOOD],
  ['frozenTicks', '冰冻', '#8ceaff'],
  ['stasisTicks', '定身', '#8ceaff'],
  ['airborneTicks', '震飞', BAD],
  ['charmedTicks', '魅惑', '#ff9acb'],
  ['sparkTicks', '带电', '#ffe435'],
  ['pushTicks', '击退', '#35f6e4'],
  ['plagueTicks', '感染', '#b9f24b'],
  ['slowTicks', '减速', BAD],
];

const secondsOf = (ticks) => (Math.ceil((ticks * 10) / TICK_HZ) / 10).toFixed(1);

/** 当前生效的全部状态，按显示顺序排列。 */
export function listBuffs({ alive, hp, shield, status = {}, telemetry }) {
  if (!alive || hp <= 0) return [];
  const buffs = [];
  if (telemetry?.copiedKey) {
    buffs.push({ text: `模仿·${ROLE_BY_KEY[telemetry.copiedKey].name} ${secondsOf(telemetry.copyTicksRemaining)}`, color: FORM });
  }
  if (shield > 0) buffs.push({ text: `护盾 ${Math.round(shield)}`, color: SHIELD });
  for (const [field, name, color] of TIMED) {
    const ticks = status[field];
    if (ticks > 0) buffs.push({ text: ticks > BRIEF_TICKS ? `${name} ${secondsOf(ticks)}` : name, color });
  }
  if (status.chillStacks > 0) buffs.push({ text: `寒气 ${status.chillStacks}/3`, color: '#8ceaff' });
  if (status.grappledById != null) buffs.push({ text: '被咬住', color: BAD });
  return buffs;
}
