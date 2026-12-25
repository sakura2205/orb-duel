// BOSS 战设置：选挑战人数，角色随机抽取或进选角界面自己挑。
import { MAX_SEATS } from '../../config/constants.js';
import { BOSS_CATALOG, SQUAD_SIZE_MIN } from '../../config/bosses.js';
import { getRolePalette } from '../design/palette.js';
import { bindDialog } from './dialog.js';
import { bindRangeField } from './range-field.js';

const DEFAULT_SIZE = 4;

export class BossSetupView {
  /**
   * @param {object} options
   * @param {(choice: { boss: string, size: number }) => void} options.onRandom 随机抽人并开打。
   * @param {(choice: { boss: string, size: number }) => void} options.onPick 进入选角界面。
   */
  constructor({ root, portraits, onRandom, onPick }) {
    this.root = root;
    this.portraits = portraits;
    this.boss = BOSS_CATALOG[0];
    this.dialog = bindDialog(root, 'boss');
    this.size = bindRangeField(root, {
      id: 'boss-size', min: SQUAD_SIZE_MIN, max: MAX_SEATS, value: DEFAULT_SIZE, onChange: () => this.#showHp(),
    });
    this.buttons = [['boss-random', onRandom], ['boss-pick', onPick]].map(([id, action]) => {
      const button = this.byId(id);
      if (button) {
        button.onclick = () => {
          this.dialog.close();
          action({ boss: this.boss.key, size: this.size.value });
        };
      }
      return button;
    });
  }

  byId(id) {
    return this.root?.getElementById?.(id) ?? null;
  }

  open() {
    this.#showBoss();
    this.dialog.open();
  }

  destroy() {
    this.dialog.dispose();
    this.size.dispose();
    for (const button of this.buttons) if (button) button.onclick = null;
  }

  #showBoss() {
    const { key, name, summary, skills } = this.boss;
    const intro = this.byId('boss-intro');
    if (intro) {
      intro.innerHTML =
        `<div class="boss-art">${this.portraits.getImgHtml(key)}</div>` +
        `<div><h3 style="color:${getRolePalette(key).uiText}">${name}</h3><p>${summary}</p><p id="boss-hp"></p></div>` +
        `<ul>${skills.map((skill) => `<li>${skill}</li>`).join('')}</ul>`;
    }
    this.#showHp();
  }

  #showHp() {
    const hp = this.byId('boss-hp');
    if (hp) hp.textContent = `生命 ${this.boss.hpPerSeat * this.size.value}`;
  }
}
