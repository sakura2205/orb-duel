// 车轮战设置：选队伍数量与每队人数，角色由开战时随机抽取。
import { RELAY_SIZE_MAX, RELAY_SIZE_MIN, RELAY_TEAMS_MAX, RELAY_TEAMS_MIN, TEAM_CATALOG } from '../../config/teams.js';
import { bindRangeField } from './range-field.js';

const DEFAULT_SIZE = 3;

export class RelaySetupView {
  /** @param {{ onStart: (options: { teams: number, size: number }) => void }} options */
  constructor({ root, onStart }) {
    this.root = root;
    this.dialog = this.byId('relay');
    const onChange = () => this.#showSummary();
    this.teams = bindRangeField(root, {
      id: 'relay-teams', min: RELAY_TEAMS_MIN, max: RELAY_TEAMS_MAX, value: RELAY_TEAMS_MIN, onChange,
    });
    this.size = bindRangeField(root, {
      id: 'relay-size', min: RELAY_SIZE_MIN, max: RELAY_SIZE_MAX, value: DEFAULT_SIZE, onChange,
    });
    this.startButton = this.byId('relay-start');
    if (this.startButton) {
      this.startButton.onclick = () => {
        this.close();
        onStart({ teams: this.teams.value, size: this.size.value });
      };
    }
    if (this.dialog) {
      this.dialog.onclick = (e) => {
        if (e?.target === this.dialog) this.close();
      };
    }
    this.#showSummary();
  }

  byId(id) {
    return this.root?.getElementById?.(id) ?? null;
  }

  open() {
    if (this.dialog && !this.dialog.open) this.dialog.showModal();
  }

  close() {
    if (this.dialog?.open) this.dialog.close();
  }

  destroy() {
    this.teams.dispose();
    this.size.dispose();
    if (this.startButton) this.startButton.onclick = null;
    if (this.dialog) this.dialog.onclick = null;
  }

  /** 例如 3V3V3，下面列出参战的队伍。 */
  #showSummary() {
    const versus = this.byId('relay-versus');
    if (versus) versus.textContent = Array(this.teams.value).fill(this.size.value).join('V');
    const list = this.byId('relay-team-list');
    if (list) {
      list.innerHTML = TEAM_CATALOG.slice(0, this.teams.value)
        .map(({ name, color }) => `<li style="--team:${color}">${name}</li>`).join('');
    }
  }
}
