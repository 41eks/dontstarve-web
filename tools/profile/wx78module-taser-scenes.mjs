import { defineScene, pigmanAnimations } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';

const scene = (name, seed, { prefabFiles = [], animations = {}, ...rest }) =>
  defineScene(name, seed, {
    ...rest,
    prefabFiles: ['prefabs/wx78_modules.lua', 'prefabs/sparks.lua', 'prefabs/fx.lua', ...prefabFiles],
    animations: { chips: ['wx_chips.zip'], ...animations },
  });

/** WX-78 as far as the module asks: a player with health, an inventory and the module bars. */
const wx = {
  id: 'wx',
  player: true,
  health: 150,
  damage: 34,
  radius: 0.5,
  inventory: true,
  components: ['upgrademoduleowner'],
};
const module = { id: 'module', prefab: 'wx78module_taser' };
const foe = { id: 'foe', tags: ['character'], health: 150, damage: 10, radius: 0.5, position: [1.5, 0, 0] };
/** TUNING.WX78_INITIAL_MAXCHARGELEVEL. */
const plug = { module: ['module', 'wx', 6] };
const hit = { attack: ['foe', 'wx'] };

export const taserScenes = [
  ...standardScenes('wx78module_taser', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/wx78_modules.lua'],
    animations: { chips: ['wx_chips.zip'] },
  }),
  // The second hit comes 2 ticks after the first, within the cooldown of 0.1 s, the third after it.
  scene('taser-shock', 42, {
    entities: [wx, module, foe],
    steps: [plug, hit, { advance: 2 }, hit, { advance: 5 }, hit, { advance: 5 }],
  }),
  // A raincoat insulates its wearer.
  scene('taser-insulated', 42, {
    entities: [wx, module, { ...foe, inventory: true }, { id: 'coat', prefab: 'raincoat' }],
    prefabFiles: ['prefabs/raincoat.lua'],
    animations: { torso_rain: ['torso_rain.zip'] },
    steps: [plug, { equip: ['coat', 'foe'] }, hit, { advance: 5 }],
  }),
  // GetWetMultiplier is 1 with the tag `wet`.
  scene('taser-wet', 42, {
    entities: [wx, module, { ...foe, tags: ['character', 'wet'] }],
    steps: [plug, hit, { advance: 5 }],
  }),
  // The original pigman attacks and is electrocuted; the shock forks to the one next to it 11 ticks later. The attacker
  // leaves `electrocute` for `hit` in the same tick: SGpig.lua's attack removes `busy` once DoAttack returns, by then from
  // the new state.
  scene('taser-pigman', 42, {
    entities: [
      { ...wx, health: 1000 },
      module,
      { id: 'pig', prefab: 'pigman', position: [2, 0, 0] },
      { id: 'other', prefab: 'pigman', position: [4, 0, 0] },
    ],
    prefabFiles: ['prefabs/pigman.lua', 'prefabs/electrocute_fx.lua'],
    animations: { ...pigmanAnimations, shock_fx: ['shock_fx.zip'] },
    steps: [plug, { target: ['pig', 'wx'] }, { advance: 240 }],
  }),
];
