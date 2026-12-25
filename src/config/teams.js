// 车轮战的队伍：以颜色命名，key 直接用作座位的 factionId。

export const TEAM_CATALOG = Object.freeze([
  Object.freeze({ key: 'red', name: '红队', color: '#ff5f5f' }),
  Object.freeze({ key: 'blue', name: '蓝队', color: '#4f9dff' }),
  Object.freeze({ key: 'green', name: '绿队', color: '#4fd673' }),
  Object.freeze({ key: 'yellow', name: '黄队', color: '#ffd84a' }),
  Object.freeze({ key: 'purple', name: '紫队', color: '#b57bff' }),
  Object.freeze({ key: 'orange', name: '橙队', color: '#ff9d3f' }),
]);

export const TEAM_BY_KEY = Object.freeze(Object.fromEntries(TEAM_CATALOG.map((team) => [team.key, team])));

/** 车轮战的队伍数量与每队人数范围。 */
export const RELAY_TEAMS_MIN = 2;
export const RELAY_TEAMS_MAX = TEAM_CATALOG.length;
export const RELAY_SIZE_MIN = 1;
export const RELAY_SIZE_MAX = 9;

/** 校验车轮战座位：每个座位都要有队伍，队伍数量与每队人数在范围内；返回违规描述数组。 */
export function validateRelaySeats(seats) {
  const sizes = new Map();
  for (const { factionId = null } of seats) sizes.set(factionId, (sizes.get(factionId) ?? 0) + 1);
  const errors = [];
  if (sizes.has(null)) errors.push('relay seats need a factionId');
  if (sizes.size < RELAY_TEAMS_MIN || sizes.size > RELAY_TEAMS_MAX) {
    errors.push(`relay needs ${RELAY_TEAMS_MIN}..${RELAY_TEAMS_MAX} teams`);
  }
  if ([...sizes.values()].some((size) => size > RELAY_SIZE_MAX)) {
    errors.push(`relay allows at most ${RELAY_SIZE_MAX} balls per team`);
  }
  return errors;
}
