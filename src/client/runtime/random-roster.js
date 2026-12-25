// 客户端随机选角（开始页插画、随机乱斗、车轮战、BOSS 战）。
// 只决定阵容，对局内的随机仍全部来自引擎种子。
import { ROLE_CATALOG } from '../../config/catalog.js';
import { TEAM_CATALOG } from '../../config/teams.js';

/** 抽取 count 个互不重复的角色 key，exclude 中的角色不参与。 */
export function pickRandomRoles(count, { exclude = [], random = Math.random } = {}) {
  const pool = ROLE_CATALOG.map((meta) => meta.key).filter((key) => !exclude.includes(key));
  const picked = [];
  while (picked.length < count && pool.length) {
    picked.push(...pool.splice(Math.floor(random() * pool.length), 1));
  }
  return picked;
}

/** 随机乱斗阵容：人数在 min～max 之间随机（含两端），角色不重复。 */
export function drawBrawlSeats({ min, max }, random = Math.random) {
  return drawSeats(min + Math.floor(random() * (max - min + 1)), random);
}

/** 抽取 count 个不重复角色组成席位。 */
export function drawSeats(count, random = Math.random) {
  return pickRandomRoles(count, { random }).map((roleKey) => ({ roleKey }));
}

/** 车轮战阵容：teams 队、每队 size 人，全场角色不重复；同队的先后就是上场顺序。 */
export function drawRelaySeats({ teams, size }, random = Math.random) {
  return pickRandomRoles(teams * size, { random })
    .map((roleKey, i) => ({ roleKey, factionId: TEAM_CATALOG[Math.floor(i / size)].key }));
}
