import { defineScene } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';

/** The pile, all ten entries of its loot table, and what a pile without a scion leaves. */
const pileFiles = [
  'prefabs/chessjunk.lua',
  'prefabs/trinkets.lua',
  'prefabs/gears.lua',
  'prefabs/gem.lua',
  'prefabs/thulecite.lua',
  'prefabs/structure_collapse_fx.lua',
];
const pileAnimations = {
  chessmonster_ruins: ['chessmonster_ruins.zip'],
  trinkets: ['trinkets.zip'],
  gears: ['gears.zip'],
  gems: ['gems.zip'],
  thulecite: ['thulecite.zip'],
};

/** lootdropper.lua defines SetSharedLootTable, which the prefab files call as they load. */
const lootModule = 'components/lootdropper';

const pile = (style, id = 'pile', x = 0) => ({ id, prefab: `chessjunk${style}`, position: [x, 0, 0] });
/** Someone a clockwork can follow (leader) and remember (userid). */
const player = (id, x) => ({
  id,
  position: [x, 0, 0],
  health: 1000,
  damage: 10,
  radius: 0.5,
  player: true,
  userid: `KU_${id}`,
  tags: ['character'],
  components: ['leader'],
});
const gears = ['gears1', 'gears2', 'gears3'].map(id => ({ id, prefab: 'gears', position: [30, 0, 30] }));
/** Each is one work: three take the pile from 3 to its 6. */
const repair = gears.flatMap(({ id }) => [{ repair: [id, 'pile', 'doer'] }, { advance: 5 }]);

const scionScene = (name, seed, { entities, steps }) =>
  defineScene(name, seed, {
    entities,
    steps,
    worldEvents: ['ms_sendlightningstrike'],
    // knightbrain.lua uses Leash and FaceEntity without requiring them.
    extraModules: [
      'tiledefs',
      'recipes',
      'ocean_util',
      'prefabutil',
      lootModule,
      'behaviours/leash',
      'behaviours/faceentity',
    ],
    prefabFiles: [...pileFiles, 'prefabs/fx.lua', 'prefabs/bishop.lua', 'prefabs/knight.lua', 'prefabs/rook.lua'],
    animations: {
      ...pileAnimations,
      max_fx: ['max_fx.zip'],
      bishop: ['bishop.zip'],
      knight: ['knight.zip'],
      rook: ['rook.zip', 'rook_attacks.zip'],
    },
    calls: {
      workable: ['WorkedBy', 'SetWorkLeft'],
      repairable: ['Repair'],
      lootdropper: ['AddChanceLoot', 'DropLoot'],
      combat: ['SetTarget'],
      follower: ['SetLeader'],
      followermemory: ['RememberAndSetLeader', 'RememberLeaderDetails'],
    },
  });

/**
 * OnHammered's 10% (Lua 112-114): the seed is one whose roll succeeds. The scion goes for the hammerer; the bystander and
 * the second pile beside it are left alone.
 */
const hammered = (style, seed) =>
  scionScene(`hammer-scion-${style}`, seed, {
    entities: [pile(style), player('hammerer', 2), player('bystander', 14), pile(style, 'far', 3)],
    steps: [
      ...Array.from({ length: 3 }, () => [{ work: ['pile', 'hammerer', 1] }, { advance: 10 }]).flat(),
      { advance: 20 },
    ],
  });

export const chessjunkScenes = [
  ...standardScenes('chessjunk1', {
    chains: ['blast'],
    extraModules: [lootModule],
    prefabFiles: pileFiles,
    animations: pileAnimations,
  }),
  hammered(1, 33),
  hammered(2, 35),
  hammered(3, 33),
  // OnPlayerRepaired (Lua 91-98): the scion takes who repaired the pile as its leader, and not who stands closer.
  scionScene('repair-doer', 42, {
    entities: [pile(1), player('doer', 6), player('friend', 3), pile(1, 'far', 5), ...gears],
    steps: [...repair, { advance: 40 }],
  }),
  // The doer dies before the 0.7 s are over: the nearest player alive within 20 is befriended (Lua 73-79).
  scionScene('repair-doer-dead', 42, {
    entities: [pile(2), player('doer', 2), player('friend', 10), player('near', 4), ...gears],
    steps: [...repair, { health: ['doer', 0] }, { advance: 40 }],
  }),
  // Nobody is left within 20: the scion remembers who repaired it (Lua 80-84) and follows them once they live again.
  scionScene('repair-remembered', 42, {
    entities: [pile(3), player('doer', 2), player('friend', 25), ...gears],
    steps: [...repair, { health: ['doer', 0] }, { advance: 40 }, { health: ['doer', 1000] }, { advance: 120 }],
  }),
];
