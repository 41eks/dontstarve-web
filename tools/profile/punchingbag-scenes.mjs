/** main.lua's modules that entities, components, stategraphs and brains need, in its order. */
const modules = [
  'class',
  'vector3',
  'util',
  'vecutil',
  'vec3util',
  'mathutil',
  'math2d',
  'strings',
  'stringutil',
  'constants',
  'tuning',
  'simutil',
  'mainfunctions',
  'stats',
  'scheduler',
  'stategraph',
  'behaviourtree',
  'brain',
  'actions',
  'entityscript',
  'prefabs',
  'netvars',
  'update',
  'physics',
  'componentutil',
  'standardcomponents',
  'gamemodes',
  'skinsutils',
  'fonts',
];

const scene = (name, seed, { entities, steps, prefabFiles = [], animations = {} }) => ({
  name,
  seed,
  modules,
  prefabFiles: [
    'prefabs/punchingbag.lua',
    'prefabs/armor_bramble.lua',
    'prefabs/bramblefx.lua',
    'prefabs/inventoryitem_classified.lua',
    'prefabs/inventory_classified.lua',
    ...prefabFiles,
  ],
  animations: {
    punchingbag: ['punchingbag.zip'],
    armor_bramble: ['armor_bramble.zip'],
    bramblefx: ['bramblefx.zip'],
    ...animations,
  },
  // combat:GetAttacked and DoAttack both settle the hit in GetAttacked_Internal.
  calls: { combat: ['DoAttack', 'GetAttacked_Internal'], armor: ['TakeDamage'] },
  quiet: ['entitywake', 'locomote', 'newstate', 'animqueueover'],
  entities,
  steps,
});

const bag = { id: 'bag', prefab: 'punchingbag' };
const armor = { id: 'armor', prefab: 'armor_bramble', position: [1, 0, 0] };
/** A player with the damage of a spear (TUNING.SPEAR_DAMAGE), within combat.lua's default range of 3. */
const attacker = {
  id: 'attacker',
  player: true,
  health: 150,
  damage: 34,
  radius: 0.5,
  position: [1.5, 0, 0],
  inventory: true,
};
const bystander = (id, x) => ({ id, tags: ['character'], health: 150, damage: 10, radius: 0.5, position: [x, 0, 0] });
const wear = { give: ['armor', 'bag', 'attacker'] };
const attack = { attack: ['attacker', 'bag'] };

/**
 * The bag under real attacks, over the original combat, health, inventory, armor, equippable and trader. Each `advance`
 * counts ticks of 1/30 s.
 */
export const punchingbagScenes = [
  // The baseline: no armor. The second hit lands on frame 2 of `hit`, the third after the clip is over.
  scene('bare-bag', 42, {
    entities: [bag, attacker],
    steps: [attack, { advance: 2 }, attack, { advance: 30 }, attack],
  }),
  // The thorns reach the attacker, then the bystander at 3; never the one at 5. The second attack comes 5 ticks later,
  // within the 0.3 s cooldown, the third after it.
  scene('bramble-thorns', 42, {
    entities: [bag, armor, attacker, bystander('near', -3), bystander('far', -5)],
    steps: [wear, attack, { advance: 5 }, attack, { advance: 15 }, attack, { advance: 20 }],
  }),
  // A hit of no damage is `blocked`, which also releases thorns; the bag's own damage does not.
  scene('bramble-blocked', 42, {
    entities: [bag, armor, attacker],
    steps: [wear, { hit: ['bag', 'attacker', 0] }, { advance: 20 }, { hit: ['bag', 'bag', 10] }, { advance: 20 }],
  }),
  // The hit that breaks the armor.
  scene('bramble-breaks', 42, {
    entities: [bag, armor, attacker],
    steps: [wear, { armorCondition: ['armor', 20] }, attack, { advance: 20 }, attack, { advance: 5 }],
  }),
  // The original pigman, with SGpig and its brain, against the armor.
  scene('bramble-pigman', 42, {
    entities: [bag, armor, { id: 'pig', prefab: 'pigman', position: [2, 0, 0] }],
    prefabFiles: ['prefabs/pigman.lua'],
    animations: { pigman: ['ds_pig_basic.zip', 'ds_pig_actions.zip', 'ds_pig_attacks.zip'] },
    steps: [{ give: ['armor', 'bag', 'pig'] }, { engage: ['pig', 'bag'] }, { advance: 240 }],
  }),
];
