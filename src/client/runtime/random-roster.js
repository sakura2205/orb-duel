// 客户端随机选角（开始页插画、随机乱斗、新增席位）。
// 只决定阵容，对局内的随机仍全部来自引擎种子。
import { ROLE_CATALOG } from '../../config/catalog.js';

/** 抽取 count 个互不重复的角色 key，exclude 中的角色不参与。 */
export function pickRandomRoles(count, { exclude = [], random = Math.random } = {}) {
  const pool = ROLE_CATALOG.map((meta) => meta.key).filter((key) => !exclude.includes(key));
  const picked = [];
  while (picked.length < count && pool.length) {
    picked.push(...pool.splice(Math.floor(random() * pool.length), 1));
  }
  return picked;
}
