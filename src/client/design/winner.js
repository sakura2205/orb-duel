import { BOSS_FACTION, BOSS_UNIT_BY_KEY, SQUAD_FACTION } from '../../config/bosses.js';
import { ROLE_BY_KEY } from '../../config/catalog.js';
import { TEAM_BY_KEY } from '../../config/teams.js';

/** 胜方的显示名：车轮战为队名，BOSS 战为挑战者或 BOSS，否则为角色名；平局返回 null。 */
export function winnerName({ winnerFactionId, winnerBallId, balls }) {
  if (winnerFactionId === SQUAD_FACTION) return '挑战者';
  if (winnerFactionId === BOSS_FACTION) {
    return BOSS_UNIT_BY_KEY[balls.find((ball) => ball.factionId === BOSS_FACTION).roleKey].name;
  }
  const team = TEAM_BY_KEY[winnerFactionId];
  if (team) return team.name;
  const winner = balls.find((ball) => ball.id === winnerBallId)
    ?? balls.find((ball) => ball.alive && ball.hp > 0);
  return winner ? (ROLE_BY_KEY[winner.roleKey]?.name ?? winner.roleKey) : null;
}
