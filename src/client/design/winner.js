import { ROLE_BY_KEY } from '../../config/catalog.js';
import { TEAM_BY_KEY } from '../../config/teams.js';

/** 胜方的显示名：组队时为队名，否则为角色名；平局返回 null。 */
export function winnerName({ winnerFactionId, winnerBallId, balls }) {
  const team = TEAM_BY_KEY[winnerFactionId];
  if (team) return team.name;
  const winner = balls.find((ball) => ball.id === winnerBallId)
    ?? balls.find((ball) => ball.alive && ball.hp > 0);
  return winner ? (ROLE_BY_KEY[winner.roleKey]?.name ?? winner.roleKey) : null;
}
