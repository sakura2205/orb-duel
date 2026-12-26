import { BOSS_BY_KEY, BOSS_UNIT_BY_KEY } from '../../config/bosses.js';
import { ROLE_BY_KEY } from '../../config/catalog.js';
import { TEAM_BY_KEY } from '../../config/teams.js';
import { ROLE_PALETTE, getSeatPalettes } from '../design/palette.js';
import { winnerName } from '../design/winner.js';
import { RoleVisualRegistry } from '../roles/index.js';
import { listBuffs } from './ball-status.js';

const MODE_STATUS_LABELS = Object.freeze({
  ready: '准备就绪',
  running: '对战中',
  paused: '已暂停',
  ended: '已结束',
});

const PLAY_BUTTON_LABELS = Object.freeze({
  ready: '开始对战',
  running: '暂停对战',
  paused: '继续对战',
  ended: '再来一局',
});

const PLAY_ICON_PATH = 'M6 4l13 8-13 8z';
const PAUSE_ICON_PATH = 'M5 4h4v16H5zM15 4h4v16h-4z';

// 与角色的纯文本 telemetry 共用文案，只强调基线中的数值或控制状态。
const VALUE_PATTERNS = {
  sword: /攻击 (\d+)$/,
  vampire: /吸血中? (\d+ 秒)/,
  shield: /护盾 (\d+)/,
  portal: /传送门 (\d+)/,
  garden: /荆棘 (\d+)/,
};
const COOLDOWNS = new Set(['frost', 'lightning', 'charm', 'gravity', 'wind', 'rock', 'magnet', 'time']);

/** 模仿者变身后，技能状态按被模仿的角色显示。 */
function skillOf({ roleKey, telemetry }) {
  return telemetry?.copied ? { roleKey: telemetry.copiedKey, telemetry: telemetry.copied } : { roleKey, telemetry };
}

function renderStatus(root, el, ball, text) {
  const { roleKey } = skillOf(ball);
  const pattern = COOLDOWNS.has(roleKey)
    ? / (\d+(?:\.\d+)? 秒|就绪|慢充|暂停)$/
    : VALUE_PATTERNS[roleKey];
  const match = pattern?.exec(text);
  if (!match) {
    el.textContent = text;
    return;
  }
  const strong = root.createElement('b');
  strong.textContent = match[1];
  const end = match.index + match[0].length;
  el.replaceChildren(text.slice(0, end - match[1].length), strong, text.slice(end));
}

function renderBuffs(root, el, buffs) {
  el.replaceChildren(...buffs.map(({ text, color }) => {
    const chip = root.createElement('span');
    chip.textContent = text;
    chip.style.color = color;
    return chip;
  }));
}

/** 车轮战一队的全部队员：已倒下、场上与候补。 */
function listMates({ lineup, reserves }, { factionId, alive }) {
  const mates = lineup.filter((seat) => seat.factionId === factionId);
  const current = mates.length - reserves.filter((seat) => seat.factionId === factionId).length - 1;
  return mates.map(({ roleKey }, i) => {
    if (i > current) return { roleKey, state: 'waiting' };
    return { roleKey, state: i === current && alive ? 'fighting' : 'out' };
  });
}

const MATE_STATES = Object.freeze({ out: '已倒下', fighting: '场上', waiting: '候补' });

/** 换人或倒下时需要重建血量卡。 */
const cardKeyOf = (balls) => balls.map(({ id, alive }) => `${id}:${alive}`).join();

/** 血量卡对应的球：各自为战时每颗一张；组队时每队一张，显示最后上场的那颗；BOSS 占最前一张，随从不列。 */
function cardBalls(balls) {
  const cards = new Map();
  for (const ball of balls) {
    if (BOSS_UNIT_BY_KEY[ball.roleKey] && !BOSS_BY_KEY[ball.roleKey]) continue;
    cards.set(TEAM_BY_KEY[ball.factionId] ? ball.factionId : ball.id, ball);
  }
  // 按座位排序：旧球移出快照后，队伍的左右次序仍不变。
  const orderOf = ({ roleKey, slotIndex }) => (BOSS_BY_KEY[roleKey] ? -1 : slotIndex);
  return [...cards.values()].sort((a, b) => orderOf(a) - orderOf(b));
}

export class HudView {
  constructor({ root, registry = RoleVisualRegistry, palette = ROLE_PALETTE, portraits = null } = {}) {
    this.root = root ?? globalThis.document ?? null;
    this.registry = registry;
    this.palette = palette;
    this.portraits = portraits;
    this.lastKey = '';
    /** 当前血量卡上的球及其生死；变化后重建卡片。 */
    this.cardKey = null;
    this.lastMode = null;
    this.announcer = null;
    this.ensureAnnouncer();
  }

  byId(id) {
    return this.root?.getElementById?.(id) ?? null;
  }

  ensureAnnouncer() {
    if (this.announcer) return this.announcer;
    const existing = this.byId('hud-announcer');
    if (existing) {
      this.announcer = existing;
      return existing;
    }
    if (typeof this.root?.createElement !== 'function') return null;
    const el = this.root.createElement('div');
    if (!el) return null;
    el.id = 'hud-announcer';
    el.className = 'sr-only';
    el.setAttribute?.('aria-live', 'polite');
    el.setAttribute?.('aria-atomic', 'true');
    const host = this.root.querySelector?.('main') ?? this.root.body ?? null;
    if (typeof host?.appendChild === 'function') {
      host.appendChild(el);
    }
    this.announcer = el;
    return el;
  }

  announce(message) {
    if (!message) return;
    const el = this.ensureAnnouncer();
    if (el) el.textContent = message;
  }

  formatStatus(ball) {
    if (!ball) return '';
    if (!ball.alive || ball.hp <= 0) return '已淘汰';
    const { roleKey, telemetry } = skillOf(ball);
    return this.registry?.formatTelemetry?.(roleKey, telemetry) ?? '';
  }

  renderRoster(snapshot) {
    if (!snapshot) return;
    const balls = cardBalls(snapshot.balls ?? []);
    this.cardKey = cardKeyOf(balls);
    const main = this.root?.querySelector?.('main');
    if (main) {
      main.className = snapshot.height > snapshot.width ? 'vertical' : '';
    }

    const hud = this.byId('hud');
    if (hud) {
      const boss = BOSS_BY_KEY[balls[0]?.roleKey];
      const count = balls.length - (boss ? 1 : 0);
      hud.className = count >= 3 ? `squad size-${count}` : '';
      const roleCounts = new Map();
      for (const ball of balls) {
        roleCounts.set(ball.roleKey, (roleCounts.get(ball.roleKey) ?? 0) + 1);
      }
      const seenRole = new Map();
      const seatPalettes = getSeatPalettes(balls.map((ball) => ball.roleKey));

      const add = (parent, tag, className = '', id = '') => {
        const el = this.root.createElement(tag);
        if (className) el.className = className;
        if (id) el.id = id;
        parent.appendChild(el);
        return el;
      };
      hud.style?.setProperty?.('--count', String(count));
      hud.replaceChildren();
      for (let i = 0; i < balls.length; i += 1) {
        const ball = balls[i];
        const meta = ROLE_BY_KEY[ball.roleKey] ?? BOSS_BY_KEY[ball.roleKey];
        const baseName = meta?.name ?? ball.roleKey;
        const sameRoleCount = roleCounts.get(ball.roleKey) ?? 1;
        const ordinal = (seenRole.get(ball.roleKey) ?? 0) + 1;
        seenRole.set(ball.roleKey, ordinal);
        const displayName = sameRoleCount > 1 ? `${baseName} #${ordinal}` : baseName;
        const uiColor =
          (ordinal > 1 || meta === boss ? seatPalettes[i] : this.palette?.[ball.roleKey])?.uiText ?? meta?.color ?? '#ffffff';
        const isRight = balls.length === 2 && !boss && i === 1;
        const fighterClass = `fighter${isRight ? ' right' : ''}${meta === boss ? ' boss' : ''}`;
        const maxHp = Math.max(0, Math.round(ball.maxHp ?? 0));

        const fighter = add(hud, 'div', fighterClass);
        fighter.dataset.role = ball.roleKey;
        fighter.dataset.slot = String(i);
        fighter.style.setProperty('--c', uiColor);
        const team = TEAM_BY_KEY[ball.factionId];
        if (team) {
          fighter.style.setProperty('--team', team.color);
          const waiting = snapshot.reserves.filter((seat) => seat.factionId === team.key).length;
          add(fighter, 'div', 'team').textContent = `${team.name} · 候补 ${waiting}`;
          add(fighter, 'div', 'mates').innerHTML = listMates(snapshot, ball).map((mate) => this.#mateHtml(mate)).join('');
        }
        const line = add(fighter, 'div', 'line');
        const name = add(line, 'span');
        name.style.color = 'var(--c)';
        name.textContent = displayName;
        const hp = add(line, 'b');
        add(hp, 'span', '', `h${i}`);
        add(hp, 'em').textContent = ` / ${maxHp}`;
        add(add(fighter, 'div', 'bar'), 'div', '', `b${i}`);
        add(fighter, 'div', 'buffs', `u${i}`);
        add(fighter, 'div', 'stat', `s${i}`);
      }
    }

    this.lastKey = '';
  }

  update(snapshot) {
    if (!snapshot) return false;
    const balls = cardBalls(snapshot.balls ?? []);
    if (this.cardKey !== null && this.cardKey !== cardKeyOf(balls)) this.renderRoster(snapshot);
    const seconds = Math.floor((snapshot.tick ?? 0) / 120);
    const keyParts = [snapshot.mode, seconds];
    const statuses = new Array(balls.length);
    const buffs = balls.map(listBuffs);

    for (let i = 0; i < balls.length; i += 1) {
      const ball = balls[i];
      const hp = Math.max(0, Math.round(ball.hp ?? 0));
      const maxHp = Math.max(0, Math.round(ball.maxHp ?? 0));
      const alive = ball.alive && ball.hp > 0 ? 1 : 0;
      const statusText = this.formatStatus(ball);
      statuses[i] = statusText;
      keyParts.push(hp, maxHp, alive, statusText, ...buffs[i].map(({ text }) => text));
    }

    const key = keyParts.join('|');
    if (key === this.lastKey) return false;
    this.lastKey = key;

    const timer = this.byId('timer');
    if (timer) {
      const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
      const ss = String(seconds % 60).padStart(2, '0');
      const modeLabel = MODE_STATUS_LABELS[snapshot.mode] ?? MODE_STATUS_LABELS.ready;
      const mode = this.root.createElement('span');
      mode.textContent = modeLabel;
      timer.replaceChildren(`${mm}:${ss}`, mode);
    }

    for (let i = 0; i < balls.length; i += 1) {
      const ball = balls[i];
      const hp = Math.max(0, Math.round(ball.hp ?? 0));
      const maxHp = ball.maxHp > 0 ? ball.maxHp : 1;
      const pct = Math.max(0, Math.min(100, (100 * Math.max(0, ball.hp ?? 0)) / maxHp));

      const hpEl = this.byId(`h${i}`);
      if (hpEl) hpEl.textContent = String(hp);

      const barEl = this.byId(`b${i}`);
      if (barEl?.style) barEl.style.width = `${pct}%`;

      const buffsEl = this.byId(`u${i}`);
      if (buffsEl) renderBuffs(this.root, buffsEl, buffs[i]);

      const statEl = this.byId(`s${i}`);
      if (statEl) renderStatus(this.root, statEl, ball, statuses[i]);
    }

    this.#handleModeAnnouncement(snapshot);
    return true;
  }

  #mateHtml({ roleKey, state }) {
    const { name } = ROLE_BY_KEY[roleKey];
    const portrait = this.portraits?.getImgHtml(roleKey) ?? '';
    return `<span class="mate ${state}" title="${name}（${MATE_STATES[state]}）">${portrait}<i>${name}</i></span>`;
  }

  updatePlayButton(mode) {
    const btn = this.byId('play');
    if (!btn) return;
    const label = PLAY_BUTTON_LABELS[mode] ?? PLAY_BUTTON_LABELS.ready;
    const path = mode === 'running' ? PAUSE_ICON_PATH : PLAY_ICON_PATH;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = this.root.createElementNS(ns, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'currentColor');
    const icon = this.root.createElementNS(ns, 'path');
    icon.setAttribute('fill', 'currentColor');
    icon.setAttribute('d', path);
    svg.appendChild(icon);
    btn.replaceChildren(svg, label);
    btn.setAttribute?.('aria-label', label);
  }

  #handleModeAnnouncement(snapshot) {
    const prevMode = this.lastMode;
    const nextMode = snapshot.mode;
    if (prevMode === nextMode) return;
    this.lastMode = nextMode;

    if (prevMode === null && nextMode === 'ready') return;

    if (nextMode === 'running') {
      this.announce(prevMode === 'paused' ? '对战已继续' : '对战开始');
    } else if (nextMode === 'paused') {
      this.announce('对战已暂停');
    } else if (nextMode === 'ended') {
      const name = winnerName(snapshot);
      this.announce(name ? `对战结束，${name}获胜` : '对战结束，平局');
    }
  }
}
