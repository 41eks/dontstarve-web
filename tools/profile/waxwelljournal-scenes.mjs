import { defineScene, pigmanAnimations } from './scene-definition.mjs';

const scene = (name, seed, { prefabFiles = [], animations = {}, ...rest }) =>
  defineScene(name, seed, {
    ...rest,
    prefabFiles: [
      'prefabs/waxwelljournal.lua',
      'prefabs/shadow_trap.lua',
      'prefabs/shadow_pillar.lua',
      'prefabs/shadow_glob_fx.lua',
      'prefabs/shadowwaxwell.lua',
      'prefabs/reticuleaoe.lua',
      ...prefabFiles,
    ],
    animations: {
      book_maxwell: ['book_maxwell.zip'],
      shadow_trap: ['shadow_trap.zip'],
      shadow_trap_debuff: ['shadow_trap_debuff.zip'],
      splash_weregoose_fx: ['splash_weregoose_fx.zip'],
      shadow_pillar_fx: ['shadow_pillar_fx.zip'],
      cane_shadow_fx: ['cane_shadow_fx.zip'],
      statue_ruins_fx: ['statue_ruins_fx.zip'],
      reticuleaoe: ['reticuleaoe.zip'],
      ...animations,
    },
    calls: {
      fueled: ['DoDelta'],
      hauntable: ['Panic'],
      locomotor: ['SetExternalSpeedMultiplier', 'RemoveExternalSpeedMultiplier'],
    },
  });

/**
 * Maxwell as far as the book asks: a player with its tag, sanity and an inventory, away from the trap. `spawnprotection` keeps
 * sanity:OnUpdate from asking for a player's stategraph: only what a spell costs changes it.
 */
const maxwell = {
  id: 'maxwell',
  player: true,
  tags: ['shadowmagic', 'spawnprotection'],
  health: 75,
  damage: 10,
  radius: 0.5,
  inventory: true,
  components: ['sanity'],
  position: [-30, 0, 0],
};
const book = { id: 'book', prefab: 'waxwelljournal' };
const trap = 'shadow_trap#1';
const pigman = (id, x) => ({ id, prefab: 'pigman', position: [x, 0, 0] });
/** The trap at the origin (SPELLS[3] of waxwelljournal.lua), past the 69 frames of its `spawn`. */
const set = [{ carry: ['book', 'maxwell'] }, { cast: ['book', 'maxwell', 3, 0, 0] }, { advance: 75 }];

export const shadowTrapScenes = [
  // A pigman within 6 only wakes the trap, and lets it rest when it leaves; within 3 it sets it off. All within 6 that can
  // panic do, slowed for 12 s; not the one further out, nor the fighter without `hauntable`.
  scene('trap-pigmen', 42, {
    entities: [
      maxwell,
      book,
      pigman('pig', 30),
      pigman('second', 33),
      pigman('far', 36),
      { id: 'fighter', tags: ['character'], health: 150, damage: 10, radius: 0.5, position: [0, 0, 30] },
    ],
    prefabFiles: ['prefabs/pigman.lua'],
    animations: pigmanAnimations,
    steps: [
      ...set,
      { moveTo: ['pig', 5, 0, 0] },
      { advance: 25 },
      { moveTo: ['pig', 12, 0, 0] },
      { advance: 30 },
      { moveTo: ['fighter', 1, 0, 1] },
      { moveTo: ['second', 0, 0, -5] },
      { moveTo: ['far', 0, 0, 9] },
      { moveTo: ['pig', 2, 0, 0] },
      { advance: 435 },
    ],
  }),
  // A rabbit turns into a beardling instead of panicking.
  scene('trap-rabbit', 42, {
    entities: [maxwell, book, { id: 'rabbit', prefab: 'rabbit', position: [30, 0, 0] }],
    extraModules: ['ocean_util'],
    prefabFiles: ['prefabs/rabbit.lua', 'prefabs/fx.lua'],
    animations: { rabbit: ['ds_rabbit_basic.zip'] },
    steps: [...set, { moveTo: ['rabbit', 2, 0, 0] }, { advance: 90 }],
  }),
  // At the end of its three days the trap goes without touching the pigman that woke it.
  scene('trap-expires', 42, {
    entities: [maxwell, book, pigman('pig', 5)],
    prefabFiles: ['prefabs/pigman.lua'],
    animations: pigmanAnimations,
    steps: [...set, { timeLeft: [trap, 'lifetime', 1] }, { advance: 90 }],
  }),
];
