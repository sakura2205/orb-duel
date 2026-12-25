import { BOSS_BY_KEY } from '../../config/bosses.js';
import { ROLE_BY_KEY } from '../../config/catalog.js';
import { mapOf } from '../../config/custom-map.js';
import { ROLE_PALETTE, getRolePalette } from '../design/palette.js';
import { renderMapGuide } from './map-guide.js';

/** 本场说明：当前地图的地形说明与场上角色的技能简介，全部角色见角色图鉴。 */
export class RulesView {
  constructor({ root, palette = ROLE_PALETTE } = {}) {
    this.root = root ?? globalThis.document ?? null;
    this.palette = palette;
    this.closeButton = null;

    this.#enhanceHeader();
    this.#bindEvents();
  }

  byId(id) {
    return this.root?.getElementById?.(id) ?? null;
  }

  /** @param {{ mapKey: string, customMap?: object, balls: readonly { roleKey: string }[], reserves?: readonly { roleKey: string }[] }} snapshot 重复的角色只列一次，车轮战连候补一起列，BOSS 排在最前。 */
  open({ mapKey, customMap, balls, reserves = [] }) {
    this.#renderMap(mapOf({ mapKey, customMap }));
    this.#renderRoles([...new Set([...balls, ...reserves].map((ball) => ball.roleKey))]);
    const dialog = this.byId('rules');
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.open = true;
    }
  }

  close() {
    const dialog = this.byId('rules');
    if (!dialog) return;
    if (typeof dialog.close === 'function') {
      dialog.close();
    } else {
      dialog.open = false;
    }
  }

  destroy() {
    const dialog = this.byId('rules');
    if (dialog) dialog.onclick = null;
    if (this.closeButton) this.closeButton.onclick = null;
  }

  #renderMap(map) {
    const name = this.byId('rules-map-name');
    if (name) name.textContent = `地图：${map.name}`;
    renderMapGuide({ note: this.byId('rules-map-note'), legend: this.byId('rules-map-legend') }, map);
  }

  #renderRoles(roleKeys) {
    const list = this.byId('role-list');
    if (!list) return;
    const bosses = roleKeys.filter((key) => BOSS_BY_KEY[key]).map((key) => {
      const { name, summary, skills } = BOSS_BY_KEY[key];
      return `<p><b style="color:${getRolePalette(key).uiText}">BOSS　${name}</b><br>${summary}<br>${skills.join('<br>')}</p>`;
    });
    list.innerHTML = bosses.join('') + roleKeys.filter((key) => ROLE_BY_KEY[key]).map((roleKey) => {
      const role = ROLE_BY_KEY[roleKey];
      const [skill, , trigger] = role.specialty;
      const color = this.palette?.[roleKey]?.uiText ?? role.color;
      return `<p><b style="color:${color}">${role.name}　${skill} · ${trigger}</b><br>${role.hp} 血。${role.description}</p>`;
    }).join('');
  }

  #enhanceHeader() {
    const dialog = this.byId('rules');
    if (
      !dialog ||
      typeof this.root?.createElement !== 'function' ||
      typeof dialog.querySelector !== 'function' ||
      typeof dialog.insertBefore !== 'function'
    ) {
      return;
    }
    if (dialog.querySelector('.rules-head')) return;

    const heading = dialog.querySelector('h2');
    if (!heading) return;

    const head = this.root.createElement('div');
    const closeBtn = this.root.createElement('button');
    if (!head || !closeBtn || typeof head.appendChild !== 'function') return;

    head.className = 'rules-head';
    closeBtn.type = 'button';
    closeBtn.className = 'icon rules-close';
    closeBtn.textContent = '×';
    closeBtn.setAttribute?.('data-close', '');
    closeBtn.setAttribute?.('aria-label', '关闭');
    closeBtn.onclick = () => this.close();

    dialog.insertBefore(head, heading);
    head.appendChild(heading);
    head.appendChild(closeBtn);
    this.closeButton = closeBtn;
  }

  #bindEvents() {
    const dialog = this.byId('rules');
    if (dialog) {
      dialog.onclick = (e) => {
        if (e?.target === dialog) this.close();
      };
    }
  }
}
