import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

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
 * setters to record by engine component; `ocean`, for open ocean instead of grass, on which a boat is a platform;
 * `cave`, for a cave with its quaker; `gravity`, the pull per second squared on what has a mass, which hangs in the air
 * without it; `worldEvents`, the events pushed on the world to record; `worldComponents`, more original components of the
 * world; `season`, that of a world without `clock`, autumn if not given; `light`, how light it is everywhere, 1 if not given,
 * whatever the hour; `nightmare`, for a cave whose ruins go through the nightmare cycle, from its `phase` on; `noEvent`, for a world without a special event, whose loot everything killed
 * would roll for; `fields`, paths into an entity to keep after each step, by its prefab (`_lightinst.Light.GetRadius`);
 * `frames`, for clips that start at the frame AnimState:SetFrame gives, which other scenes ignore;
 * `lunacy`, for lunar ground with that Map:GetLunacyAreaModifier, 0 if not given;
 * `returns`, for what the calls of `calls` return; `pvp`, for players who can strike each other;
 * `offsets`, for children that stand beside their parent, where other scenes put them on it.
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
    cave,
    gravity,
    worldEvents,
    worldComponents,
    season,
    light,
    nightmare,
    noEvent,
    fields,
    frames,
    offsets,
    lunacy,
    returns,
    pvp,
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
  cave: cave ?? (nightmare ? true : undefined),
  gravity,
  worldEvents,
  worldComponents,
  season,
  light,
  nightmare,
  noEvent,
  fields,
  frames,
  offsets,
  lunacy,
  returns,
  pvp,
  entities,
  steps,
});

/** The archives of the original pigman, whose stategraph waits for its clips. */
export const pigmanAnimations = { pigman: ['ds_pig_basic.zip', 'ds_pig_actions.zip', 'ds_pig_attacks.zip'] };

/**
 * Whether scenes can be recorded from `sourceRoot`: they read the clips of its prefabs from data/anim of the DST install,
 * which the CI runners' package of Lua scripts does not have.
 */
export const hasSceneSource = sourceRoot => Boolean(sourceRoot) && existsSync(resolve(sourceRoot, '../../../anim'));
