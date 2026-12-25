import { MAX_SEATS, MIN_SEATS } from '../../config/constants.js';
import { ABILITY_AXES, ROLE_ABILITIES, rolesByAbility } from '../../config/abilities.js';
import { BOSS_BY_KEY, SQUAD_SIZE_MIN } from '../../config/bosses.js';
import { ROLE_BY_KEY, ROLE_BY_LEGACY_ID, ROLE_CATALOG } from '../../config/catalog.js';
import { createConfigureCommand } from '../../protocol/commands.js';
import { ROLE_PALETTE, getSeatPalettes } from '../design/palette.js';
import { RoleVisualRegistry } from '../roles/index.js';
import { abilityRadarHtml } from './ability-radar.js';

const HOVER_PREVIEW_MS = 220;

function resolveRoleKey(dataset) {
  if (!dataset) return null;
  if (typeof dataset.role === 'string' && ROLE_BY_KEY[dataset.role]) {
    return dataset.role;
  }
  if (dataset.id != null && dataset.id !== '') {
    const meta = ROLE_BY_LEGACY_ID[String(dataset.id)];
    if (meta) return meta.key;
  }
  return null;
}

export class PickerView {
  constructor({
    root,
    registry = RoleVisualRegistry,
    palette = ROLE_PALETTE,
    portraits,
    livePortrait,
    listScenarios,
    onOpenPreview,
    onSelectStage,
    onReplayPreview,
    onClosePreview,
    getMatchOptions,
    onApply,
  } = {}) {
    this.root = root ?? globalThis.document ?? null;
    this.registry = registry;
    this.palette = palette;
    this.portraits = portraits ?? null;
    this.livePortrait = livePortrait ?? null;
    this.listScenarios = listScenarios ?? (() => []);
    this.onOpenPreview = onOpenPreview ?? null;
    this.onSelectStage = onSelectStage ?? null;
    this.onReplayPreview = onReplayPreview ?? null;
    this.onClosePreview = onClosePreview ?? null;
    this.getMatchOptions = getMatchOptions;
    this.onApply = onApply ?? null;

    /** 出战角色 key，长度恒在 minSeats～MAX_SEATS 之间，没有空位。 */
    this.team = [];
    /** 正在为哪个 BOSS 组队；普通选角为 null。 */
    this.bossKey = null;
    /** 图鉴按哪一维评级排序；null 为默认顺序。 */
    this.sortAxis = null;
    this.sortDescending = true;
    /** 等待换人的席位下标；此时点击角色卡会替换该席位。 */
    this.activeSeat = null;
    /** 已点选、等待「＋」上场的角色；与 activeSeat 不会同时存在。 */
    this.pickedRole = null;
    /** 选中的角色已用「＋」上场：可继续点＋，但点席位不再直接换成它。 */
    this.pickAdded = false;
    /** 最近点击的角色，悬停预览结束后恢复展示它。 */
    this.restingRole = null;
    this.shownRoleKey = null;
    this.cardsRendered = false;
    this.isOpen = false;
    this.hoverTimer = null;

    this.#bindEvents();
  }

  get minSeats() {
    return this.bossKey ? SQUAD_SIZE_MIN : MIN_SEATS;
  }

  byId(id) {
    return this.root?.getElementById?.(id) ?? null;
  }

  ensureCardsRendered() {
    if (this.cardsRendered) return;
    const cards = this.byId('cards');
    if (!cards) return;
    cards.innerHTML = ROLE_CATALOG.map((meta) => {
      const uiColor = this.palette?.[meta.key]?.uiText ?? meta.color;
      const portraitHtml = this.portraits?.getImgHtml ? this.portraits.getImgHtml(meta.key) : '';
      return (
        `<button type="button" data-role="${meta.key}" data-id="${meta.legacyId}" ` +
        `style="--t:${uiColor}" aria-label="${meta.name}">${portraitHtml}<span>${meta.name}</span></button>`
      );
    }).join('');
    this.cardsRendered = true;
    this.#renderSort();
  }

  /** 选角：以当前场上阵容为起点调整席位并开战。 */
  open(snapshot) {
    const team = snapshot.balls.filter((ball) => ROLE_BY_KEY[ball.roleKey]).slice(0, MAX_SEATS).map((ball) => ball.roleKey);
    // 从单人 BOSS 战切过来时补足人数。
    const spares = ROLE_CATALOG.map((meta) => meta.key).filter((key) => !team.includes(key));
    while (team.length < MIN_SEATS) team.push(spares.shift());
    this.#openDialog({ team, restingRole: team[0] });
  }

  /** 为 BOSS 战选挑战者，最少一人。 */
  openSquad(team, bossKey) {
    this.#openDialog({ team: [...team], bossKey, restingRole: team[0] });
  }

  /** 角色图鉴：同一界面只看角色与技能演示，不显示席位与开战按钮。 */
  openCodex() {
    const first = ROLE_CATALOG[0].key;
    this.#openDialog({ codex: true, team: [], pickedRole: first, restingRole: first });
  }

  #openDialog({ codex = false, team, bossKey = null, pickedRole = null, restingRole }) {
    this.ensureCardsRendered();
    this.bossKey = bossKey;
    this.team = team;
    this.activeSeat = null;
    this.pickedRole = pickedRole;
    this.pickAdded = false;
    this.restingRole = restingRole;
    this.refreshSeats();

    const dialog = this.byId('options');
    dialog?.classList?.toggle('codex', codex);
    const heading = this.byId('menuHeading');
    if (heading) heading.textContent = this.#headingText(codex);
    this.isOpen = true;
    if (dialog) {
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.open = true;
      }
    }

    this.show(this.restingRole, true);
  }

  #headingText(codex) {
    if (codex) return '角色图鉴';
    return this.bossKey ? `挑战${BOSS_BY_KEY[this.bossKey].name}` : '选择角色';
  }

  close() {
    const dialog = this.byId('options');
    if (dialog && typeof dialog.close === 'function') {
      dialog.close();
    } else if (dialog) {
      dialog.open = false;
    }
    if (this.isOpen) {
      this.#handleClose();
    }
  }

  show(roleKey, force = false) {
    const meta = ROLE_BY_KEY[roleKey];
    if (!meta) return;
    if (!force && this.shownRoleKey === roleKey) return;
    this.shownRoleKey = roleKey;

    const detail = this.byId('detail');
    if (!detail) return;

    const [skill, style, trigger] = meta.specialty;
    const uiColor = this.palette?.[roleKey]?.uiText ?? meta.color;
    const heroHtml = this.portraits?.getImgHtml ? this.portraits.getImgHtml(roleKey) : '';
    const scenarios = this.listScenarios(roleKey) ?? [];

    detail.style?.setProperty?.('--t', uiColor);
    const stageButtonsHtml = scenarios
      .map(
        (scene, index) =>
          `<button type="button" data-stage="${index}" data-tier="${index}">${scene.label ?? scene.name ?? scene.title ?? `阶段 ${index + 1}`}</button>`,
      )
      .join('');

    detail.innerHTML =
      `<div class="bio"><div class="hero">${heroHtml}</div>` +
      `<div class="info"><div class="identity"><h2>${meta.name}</h2><b>♥ ${meta.hp}</b><span>${style}</span></div>` +
      `<h4>${skill} · ${trigger}</h4><p>${meta.description}</p></div>${abilityRadarHtml(roleKey)}</div>` +
      `<div class="showcase"><div class="preview-tools"><strong id="demo-state">技能演示</strong>` +
      `${stageButtonsHtml}` +
      `<button type="button" id="auto-stage">轮播</button>` +
      `<button type="button" id="replay">↻ 重播</button></div>` +
      `<div id="demo-tip"></div>` +
      `<canvas id="skill-demo" width="1200" height="440" role="img" aria-label="${skill}技能演示"></canvas></div>`;

    const stageButtons = this.#getStageButtons();
    for (const button of stageButtons) {
      button.onclick = () => {
        const idx = Number(button.dataset?.stage ?? button.dataset?.tier ?? 0);
        this.onSelectStage?.(idx);
      };
    }

    const autoBtn = this.byId('auto-stage');
    if (autoBtn) autoBtn.onclick = () => this.onSelectStage?.(null);

    const replayBtn = this.byId('replay');
    if (replayBtn) replayBtn.onclick = () => this.onReplayPreview?.();

    this.livePortrait?.mount(detail.querySelector?.('.hero'), roleKey);

    const canvas = this.byId('skill-demo');
    this.onOpenPreview?.(roleKey, canvas, {
      onStage: (stageIndex, auto, tip) => this.updateStageUi(stageIndex, auto, tip),
      onBadge: (rk, telemetry) => this.updateDemoBadge(rk, telemetry),
    });
  }

  updateStageUi(stageIndex, auto, tip) {
    const autoBtn = this.byId('auto-stage');
    if (autoBtn) autoBtn.setAttribute?.('aria-pressed', String(Boolean(auto)));

    const tipEl = this.byId('demo-tip');
    if (tipEl) tipEl.textContent = tip ?? '';

    const stageButtons = this.#getStageButtons();
    for (const button of stageButtons) {
      const idx = Number(button.dataset?.stage ?? button.dataset?.tier);
      button.setAttribute?.('aria-pressed', String(idx === stageIndex));
    }
  }

  updateDemoBadge(roleKey, telemetry) {
    const status = this.byId('demo-state');
    if (!status) return;
    const text =
      typeof this.registry?.formatDemoBadge === 'function'
        ? this.registry.formatDemoBadge(roleKey, telemetry)
        : '技能演示';
    const nextText = text || '技能演示';
    if (status.textContent !== nextText) {
      status.textContent = nextText;
    }
  }

  refreshSeats() {
    const count = this.team.length;

    for (const el of this.byId('cards')?.children ?? []) {
      el.setAttribute?.('aria-pressed', String(resolveRoleKey(el.dataset) === this.pickedRole));
    }

    const hint = this.byId('active-seat');
    if (hint) hint.textContent = this.#hintText();

    const seatCount = this.byId('seat-count');
    if (seatCount) seatCount.textContent = `${count} / ${MAX_SEATS} 人`;

    const seats = this.byId('seats');
    if (seats) {
      const seatPalettes = getSeatPalettes(this.team);
      seats.innerHTML =
        this.team.map((roleKey, i) => this.#seatHtml(roleKey, i, seatPalettes[i])).join('') +
        (count < MAX_SEATS
          ? `<button type="button" class="seat-add" data-add aria-label="让选中的角色上场"${this.pickedRole ? '' : ' disabled'}>＋</button>`
          : '');
    }
  }

  destroy() {
    clearTimeout(this.hoverTimer);
    this.hoverTimer = null;

    const ids = ['seats', 'cards', 'ability-sort', 'apply', 'options'];
    for (const id of ids) {
      const el = this.byId(id);
      if (!el) continue;
      el.onclick = null;
      el.onpointerover = null;
      el.onpointerleave = null;
      el.onfocusin = null;
      el.onclose = null;
    }
  }

  #seatHtml(roleKey, i, seatPalette) {
    const { name } = ROLE_BY_KEY[roleKey];
    const removeBtn =
      this.team.length > this.minSeats
        ? `<button type="button" class="seat-remove" data-remove="${i}" aria-label="移除 P${i + 1}">×</button>`
        : '';
    return (
      `<div class="seat" style="--t:${seatPalette.uiText}">` +
      `<button type="button" data-seat="${i}" aria-pressed="${i === this.activeSeat}">` +
      `<i>P${i + 1}</i>${this.portraits?.getImgHtml?.(roleKey, seatPalette) ?? ''}<span>${name}</span></button>${removeBtn}</div>`
    );
  }

  #hintText() {
    if (this.activeSeat != null) {
      return `P${this.activeSeat + 1} ${ROLE_BY_KEY[this.team[this.activeSeat]].name} · 点角色更换`;
    }
    const isFull = this.team.length >= MAX_SEATS;
    const pickedName = ROLE_BY_KEY[this.pickedRole]?.name;
    if (pickedName && !this.pickAdded) {
      return `已选 ${pickedName} · ${isFull ? '' : '点＋上场或'}点席位换人`;
    }
    if (isFull) return `已满 ${MAX_SEATS} 人 · 点席位换人`;
    return pickedName ? `再点＋可多加一个 ${pickedName}` : '点角色再点＋上场，或点席位换人';
  }

  /** 有席位在等待换人时替换它，否则选中该角色等待「＋」。 */
  #pickRole(roleKey) {
    if (this.activeSeat != null) {
      this.team[this.activeSeat] = roleKey;
      this.activeSeat = null;
    } else {
      this.pickedRole = roleKey;
      this.pickAdded = false;
    }
    this.restingRole = roleKey;
    this.refreshSeats();
    this.show(roleKey);
  }

  /** 刚点选过角色时直接换上它，否则选中席位等待换人；再点一次取消。 */
  #clickSeat(index) {
    if (this.pickedRole && !this.pickAdded) this.team[index] = this.pickedRole;
    else this.activeSeat = index === this.activeSeat ? null : index;
    this.pickedRole = null;
    this.restingRole = this.team[index];
    this.refreshSeats();
    this.#focusSeat(`[data-seat="${index}"]`);
    this.show(this.restingRole);
  }

  #removeSeat(index) {
    if (this.team.length <= this.minSeats) return;
    this.team.splice(index, 1);
    if (index === this.activeSeat) this.activeSeat = null;
    else if (index < this.activeSeat) this.activeSeat -= 1;
    this.refreshSeats();
    this.#focusSeat(`[data-seat="${Math.min(index, this.team.length - 1)}"]`);
  }

  #addSeat() {
    if (!this.pickedRole || this.team.length >= MAX_SEATS) return;
    this.team.push(this.pickedRole);
    this.pickAdded = true;
    this.refreshSeats();
    this.#focusSeat(this.team.length < MAX_SEATS ? '[data-add]' : `[data-seat="${MAX_SEATS - 1}"]`);
  }

  /** 点新的维度从高到低排；再点一次倒过来。 */
  #sortBy(axis) {
    this.sortDescending = axis === this.sortAxis ? !this.sortDescending : true;
    this.sortAxis = axis;
    this.#renderSort();
    this.#arrangeCards();
  }

  #renderSort() {
    const bar = this.byId('ability-sort');
    if (!bar) return;
    if (!bar.children.length) {
      bar.innerHTML = ['默认', ...ABILITY_AXES]
        .map((name, i) => `<button type="button" data-axis="${i - 1}">${name}</button>`).join('');
    }
    for (const button of bar.children) {
      const axis = Number(button.dataset.axis);
      const isActive = axis === (this.sortAxis ?? -1);
      button.setAttribute('aria-pressed', String(isActive));
      if (axis < 0) continue;
      const name = ABILITY_AXES[axis];
      const [arrow, order] = this.sortDescending ? ['↓', '从高到低'] : ['↑', '从低到高'];
      button.textContent = isActive ? `${name}${arrow}` : name;
      button.title = isActive ? `${name}${order}，再点一次倒序` : `按${name}排序`;
    }
  }

  /** 卡片只换位置不重建，排序时角标显示该维度的评级。 */
  #arrangeCards() {
    const cards = this.byId('cards');
    if (!cards) return;
    const axis = this.sortAxis;
    const order = axis === null
      ? ROLE_CATALOG.map((meta) => meta.key)
      : rolesByAbility(axis, this.sortDescending);
    const cardByRole = new Map([...cards.children].map((card) => [card.dataset.role, card]));
    cards.replaceChildren(...order.map((key) => cardByRole.get(key)));
    for (const [key, card] of cardByRole) {
      if (axis === null) delete card.dataset.grade;
      else card.dataset.grade = ROLE_ABILITIES[key][axis];
    }
    cards.scrollTo?.({ left: 0, top: 0 });
  }

  /** 席位区整体重绘后把键盘焦点放回对应按钮。 */
  #focusSeat(selector) {
    this.byId('seats')?.querySelector?.(selector)?.focus?.();
  }

  #getStageButtons() {
    const detail = this.byId('detail');
    const list =
      detail?.querySelectorAll?.('[data-stage], [data-tier]') ??
      this.root?.querySelectorAll?.('[data-stage], [data-tier]') ??
      [];
    return Array.from(list);
  }

  #handleClose() {
    this.isOpen = false;
    clearTimeout(this.hoverTimer);
    this.hoverTimer = null;
    this.onClosePreview?.();
    this.livePortrait?.unmount();
    const detail = this.byId('detail');
    if (detail) detail.innerHTML = '';
    this.shownRoleKey = null;
  }

  #bindEvents() {
    const seats = this.byId('seats');
    if (seats) {
      seats.onclick = (e) => {
        clearTimeout(this.hoverTimer);
        const dataset = e?.target?.closest?.('button')?.dataset;
        if (!dataset) return;
        if (dataset.add != null) this.#addSeat();
        else if (dataset.remove != null) this.#removeSeat(Number(dataset.remove));
        else if (dataset.seat != null) this.#clickSeat(Number(dataset.seat));
      };
    }

    const cards = this.byId('cards');
    if (cards) {
      // 悬停预览其他角色，离开图鉴后回到最近点击的角色。
      cards.onpointerover = (e) => {
        if (e.pointerType === 'touch') return;
        const rk = resolveRoleKey(e?.target?.closest?.('[data-role], [data-id]')?.dataset);
        clearTimeout(this.hoverTimer);
        if (rk) this.hoverTimer = setTimeout(() => this.show(rk), HOVER_PREVIEW_MS);
      };
      cards.onpointerleave = () => {
        clearTimeout(this.hoverTimer);
        if (this.isOpen) this.show(this.restingRole);
      };
      cards.onfocusin = (e) => {
        clearTimeout(this.hoverTimer);
        const rk = resolveRoleKey(e?.target?.closest?.('[data-role], [data-id]')?.dataset);
        if (rk) this.show(rk);
      };
      cards.onclick = (e) => {
        clearTimeout(this.hoverTimer);
        const rk = resolveRoleKey(e?.target?.closest?.('[data-role], [data-id]')?.dataset);
        if (rk) this.#pickRole(rk);
      };
    }

    const sortBar = this.byId('ability-sort');
    if (sortBar) {
      sortBar.onclick = (e) => {
        const axis = Number(e?.target?.closest?.('[data-axis]')?.dataset.axis ?? NaN);
        if (Number.isNaN(axis)) return;
        this.#sortBy(axis < 0 ? null : axis);
      };
    }

    const dialog = this.byId('options');
    if (dialog) {
      dialog.onclose = () => this.#handleClose();
    }

    const applyBtn = this.byId('apply');
    if (applyBtn) {
      applyBtn.onclick = () => {
        const seats = this.team.map((roleKey) => ({ roleKey }));
        this.close();
        this.onApply?.(createConfigureCommand({ ...this.getMatchOptions(), seats, boss: this.bossKey }));
      };
    }
  }
}
