import test from 'node:test';
import assert from 'node:assert/strict';

import { ABILITY_AXES, ABILITY_GRADES, ROLE_ABILITIES } from '../../src/config/abilities.js';
import { ROLE_CATALOG } from '../../src/config/catalog.js';
import { abilityRadarHtml } from '../../src/client/ui/ability-radar.js';

test('六边形面板覆盖全部角色，每人六项且等级合法', () => {
  assert.deepEqual(Object.keys(ROLE_ABILITIES), ROLE_CATALOG.map((meta) => meta.key));
  for (const [key, grades] of Object.entries(ROLE_ABILITIES)) {
    assert.equal([...grades].length, ABILITY_AXES.length, key);
    for (const grade of grades) assert.ok(ABILITY_GRADES[grade], `${key}: ${grade}`);
  }
});

test('六边形面板按评级落点，∞ 顶到外圈，? 落在圆心并标虚线', () => {
  const sword = abilityRadarHtml('sword');
  assert.match(sword, /破坏力 A，生存力 C，控场力 E，覆盖面 D，机动性 C，变数·成长 A/);
  // 顺时针：破坏力 A、机动性 C、覆盖面 D、生存力 C、控场力 E、变数·成长 A
  assert.match(sword, /points="0,-70 36\.4,-21 24\.2,14 0,42 -12\.1,7 -60\.6,-35"/);
  assert.doesNotMatch(sword, /class="unknown"/);

  const mimic = abilityRadarHtml('mimic');
  assert.equal(mimic.split('class="unknown"').length - 1, 4);
  assert.match(mimic, / -72\.7,-42"/);
});
