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

/**
 * A scene of runtime/scene.lua named `name`. `prefabFiles` are the files whose prefabs it spawns, besides the classified
 * ones of the inventory replicas; `extraModules`, top-level modules few scenes need; `calls`, the component methods it
 * records besides the hits; `quiet`, the events it leaves out besides the usual; `positions`, to keep where each entity
 * stands after a step; `clock`, for a world whose days pass, from its `phase` and a new moon on; `engineCalls`, the
 * setters to record by engine component; `ocean`, for open ocean instead of grass, on which a boat is a platform.
 */
export const defineScene = (
  name,
  seed,
  {
    entities,
    steps,
    prefabFiles = [],
    animations = {},
    calls = {},
    extraModules = [],
    quiet = [],
    positions = false,
    clock,
    engineCalls,
    ocean,
  },
) => ({
  name,
  seed,
  modules: [...modules, ...extraModules],
  prefabFiles: [...prefabFiles, 'prefabs/inventoryitem_classified.lua', 'prefabs/inventory_classified.lua'],
  animations,
  // combat:GetAttacked and DoAttack both settle the hit in GetAttacked_Internal.
  calls: { combat: ['DoAttack', 'GetAttacked_Internal'], armor: ['TakeDamage'], ...calls },
  quiet: ['entitywake', 'locomote', 'newstate', 'animqueueover', ...quiet],
  positions,
  clock,
  engineCalls,
  ocean,
  entities,
  steps,
});

/** The archives of the original pigman, whose stategraph waits for its clips. */
export const pigmanAnimations = { pigman: ['ds_pig_basic.zip', 'ds_pig_actions.zip', 'ds_pig_attacks.zip'] };
