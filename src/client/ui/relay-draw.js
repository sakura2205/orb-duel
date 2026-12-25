// 车轮战抽人：每队一行转轮，从左到右逐个停下，全部亮相后开打。
// 阵容在开转之前已经定好，转轮只负责揭晓。
import { ROLE_BY_KEY, ROLE_CATALOG } from '../../config/catalog.js';
import { TEAM_BY_KEY } from '../../config/teams.js';
import { getRolePalette } from '../design/palette.js';

const STRIP_LENGTH = 12;
const FIRST_STOP_MS = 1100;
const STOP_STEP_MS = 420;
/** 停稳后的亮相时间，人越多留得越久。 */
const SHOW_MS = 1600;
const SHOW_PER_SEAT_MS = 50;

const stopTimeOf = (order) => FIRST_STOP_MS + order * STOP_STEP_MS;

/** 按队伍分组，保持出场顺序。 */
function groupByTeam(seats) {
  const rows = new Map();
  for (const { roleKey, factionId } of seats) {
    if (!rows.has(factionId)) rows.set(factionId, []);
    rows.get(factionId).push(roleKey);
  }
  return [...rows];
}

export class RelayDrawView {
  /** @param {{ onStop?: (order: number) => void }} options onStop 在每一列转轮停下时调用。 */
  constructor({ root, portraits, onStop = () => {} }) {
    this.root = root;
    this.portraits = portraits;
    this.onStop = onStop;
    this.still = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    this.timers = [];
    this.settled = false;
    this.showMs = SHOW_MS;
    this.onDone = null;
    this.dialog = this.byId('relay-draw');
    this.board = this.byId('relay-reels');
    this.button = this.byId('relay-draw-skip');
    if (this.dialog) this.dialog.onclose = () => this.#clearTimers();
    if (this.button) this.button.onclick = () => (this.settled ? this.#finish() : this.#settle());
  }

  byId(id) {
    return this.root?.getElementById?.(id) ?? null;
  }

  /** 播放抽人动画，结束后调用 onDone；按 Esc 关掉则不开打。 */
  play(seats, onDone) {
    if (!this.dialog) {
      onDone();
      return;
    }
    const rows = groupByTeam(seats);
    const columns = Math.max(...rows.map(([, roleKeys]) => roleKeys.length));
    this.onDone = onDone;
    this.showMs = SHOW_MS + seats.length * SHOW_PER_SEAT_MS;
    this.board.style.setProperty('--teams', rows.length);
    this.board.style.setProperty('--cols', columns);
    this.board.innerHTML = rows.map(([teamKey, roleKeys]) => this.#rowHtml(TEAM_BY_KEY[teamKey], roleKeys)).join('');
    this.#clearTimers();
    this.#setSettled(false);
    if (!this.dialog.open) this.dialog.showModal();
    if (this.still) {
      this.#settle();
      return;
    }
    for (let order = 0; order < columns; order++) this.#after(stopTimeOf(order), () => this.onStop(order));
    this.#after(stopTimeOf(columns - 1), () => this.#settle());
  }

  destroy() {
    this.#clearTimers();
    if (this.dialog) this.dialog.onclose = null;
    if (this.button) this.button.onclick = null;
  }

  #after(ms, action) {
    this.timers.push(setTimeout(action, ms));
  }

  #clearTimers() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  #setSettled(settled) {
    this.settled = settled;
    this.board.classList.toggle('settled', settled);
    if (this.button) this.button.textContent = settled ? '立即开打' : '跳过';
  }

  /** 全部停下，亮相片刻后自动开打。 */
  #settle() {
    this.#clearTimers();
    this.#setSettled(true);
    this.#after(this.showMs, () => this.#finish());
  }

  #finish() {
    this.dialog.close();
    this.onDone();
  }

  #rowHtml({ name, color }, roleKeys) {
    const reels = roleKeys.map((roleKey, order) => this.#reelHtml(roleKey, order)).join('');
    return `<section style="--team:${color}"><h3>${name}</h3><div class="reels">${reels}</div></section>`;
  }

  /** 转轮从下往上排：最上面一格是抽中的角色，其余是一闪而过的陪衬。 */
  #reelHtml(roleKey, order) {
    const strip = [roleKey];
    while (strip.length < STRIP_LENGTH) {
      strip.push(ROLE_CATALOG[Math.floor(Math.random() * ROLE_CATALOG.length)].key);
    }
    const cells = strip.map((key) => this.portraits.getImgHtml(key)).join('');
    return (
      `<div class="reel" style="--t:${getRolePalette(roleKey).uiText};--stop:${stopTimeOf(order)}ms">` +
      `<div class="reel-window"><div class="reel-strip">${cells}</div></div>` +
      `<span>${ROLE_BY_KEY[roleKey].name}</span></div>`
    );
  }
}
