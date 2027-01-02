import { args, firstArgs, ops, written } from './config-helpers.mjs';
import { heldItemArt, heldItemGround, launchHaunt } from './held-item.mjs';
import { assertChecks } from './hound-profile.mjs';
import { byName } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const TENTACLE = 'shadowtentacle';
/** Where the struck target and the owner stand, in DST units. */
const TARGET = [4, 0, -3];
const OWNER = [1, 0, 2];
/** The bat's 0.2 draw, which math.random() reaches and does not pass. */
const CHANCE = 0.2;

/**
 * The weapon's onattack(inst, owner, target) with math.random() fixed: the luck roll and the offset's start angle. `holes` answers
 * Map:IsPointNearHole for each point the search tries.
 */
const attack = (name, { random = CHANCE, target = `target:${TARGET}`, ...options } = {}) => ({
  name,
  master: true,
  seed: 42,
  ground: 'above',
  doer: { tags: ['player'], position: OWNER },
  spawnStubs: [TENTACLE],
  spawnComponents: { [TENTACLE]: ['combat'] },
  steps: [{ registeredCallback: 'SetOnAttack', args: ['doer', ...(target ? [target] : [])], random }],
  ...options,
});

const profile = {
  file: 'prefabs/ruins_bat.lua',
  scenes: standardScenes('ruins_bat', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/ruins_bat.lua'],
    animations: { ruins_bat: ['ruins_bat.zip'] },
  }),
  // componentutil.lua defines TryLuckRoll and LuckFormulas; it reads STRINGS while it loads.
  requires: ['strings', 'componentutil', 'simutil'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      equip: {},
      tuning: [
        'RUINS_BAT_DAMAGE',
        'RUINS_BAT_USES',
        'RUINS_BAT_SPEED_MULT',
        'RUINS_BAT_SHADOW_LEVEL',
        'SHADOW_TENTACLE_RUINS_BAT_CHANCE',
        'LAUNCH_SPEED_SMALL',
        'HAUNT_CHANCE_ALWAYS',
        'HAUNT_TINY',
      ],
    },
    { name: 'master-skinned', master: true, seed: 42, equip: { skin: 'ruins_bat_heavy' } },
    attack('attack'),
    // roll <= chance fails just past it.
    attack('attack-no-luck', { random: CHANCE + 0.001 }),
    // A target that the hit removed, and none: the tentacle rises by the owner without a target.
    attack('attack-removed', { target: `removed:${TARGET}` }),
    attack('attack-untargeted', { target: null }),
    // The first point is by a hole, then all three, then no ground at all.
    attack('attack-deflected', { holes: [true] }),
    attack('attack-holes', { holes: [true, true, true] }),
    attack('attack-no-ground', { ground: 'none' }),
  ],
  typeImports: [
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['CombatActor', '../../../componets/src/combat'],
    ['CombatInst', '../../../componets/src/combat'],
    ['EquipmentArtOwner', '../equipmentVisual'],
    ['EquipmentVisualItem', '../equipmentVisual'],
    ['Vec3', '../../../behaviours/src/types'],
  ],
};

/** What an attack scenario spawned: the tentacle's place, target and owner, and the bat's sounds. */
function spawned(recording) {
  const [spawn] = ops(recording, 'global', 'SpawnPrefab', { entity: 0 });
  if (!spawn) {
    return undefined;
  }
  const [prefab, { entity }] = spawn.args;
  return {
    prefab,
    position: args(recording, 'Transform', 'SetPosition', { entity }),
    target: args(recording, 'components.combat', 'SetTarget', { entity })[0],
    owner: written(recording, 'inst', 'owner', { entity }),
    sounds: firstArgs(ops(recording, 'SoundEmitter', 'PlaySound')),
  };
}

function config(snapshot) {
  const recordings = byName(snapshot);
  const { master } = recordings;
  const { tuning } = master;
  const { clip, art, archive, swapBuild, equip, clips } = heldItemArt(snapshot);
  const [damage] = args(master, 'components.weapon', 'SetDamage');
  const [uses] = args(master, 'components.finiteuses', 'SetMaxUses');
  const [shadowLevel] = args(master, 'components.shadowlevel', 'SetDefaultLevel');
  const walkspeedmult = written(master, 'components.equippable', 'walkspeedmult');
  const attacks = Object.fromEntries(
    Object.entries(recordings)
      .filter(([name]) => name.startsWith('attack'))
      .map(([name, recording]) => [name, spawned(recording)]),
  );
  const { attack: hit } = attacks;
  const distance = ({ position: [x, , z] }, [fromX, , fromZ]) => Math.hypot(x - fromX, z - fromZ);
  const near = (value, expected) => Math.abs(value - expected) < 1e-9;
  const radius = Math.round(distance(hit, TARGET) * 1e6) / 1e6;
  assertChecks('ruins_bat', {
    'tuned weapon, uses, speed and shadow level': [
      damage === tuning.RUINS_BAT_DAMAGE,
      uses === tuning.RUINS_BAT_USES,
      args(master, 'components.finiteuses', 'SetUses')[0] === uses,
      args(master, 'components.finiteuses', 'SetOnFinished')[0].name === 'inst.Remove',
      walkspeedmult === tuning.RUINS_BAT_SPEED_MULT,
      shadowLevel === tuning.RUINS_BAT_SHADOW_LEVEL,
      CHANCE === tuning.SHADOW_TENTACLE_RUINS_BAT_CHANCE,
    ],
    'it sinks and has no floater': [
      args(master, 'components.inventoryitem', 'SetSinks')[0] === true,
      art.floater === undefined,
    ],
    'its skins replace the ground build and the icon': master.skins.map(
      ({ name, spawned, operations }) =>
        spawned.length === 0 &&
        operations.map(op => `${op.name} ${op.args}`).join('; ') ===
          `SetSkin ${name},${art.build}; ChangeImageName ${name}`,
    ),
    'the tentacle rises by a valid target, else by the owner, untargeted': [
      hit.prefab === TENTACLE,
      hit.target?.kind === 'reference' && near(distance(hit, TARGET), radius),
      ['attack-removed', 'attack-untargeted'].every(
        name => attacks[name].target?.kind === 'nil' && near(distance(attacks[name], OWNER), radius),
      ),
      Object.values(attacks).every(spawn => !spawn || (spawn.position[1] === 0 && spawn.owner?.kind === 'reference')),
    ],
    'a hole turns the search to another angle': [
      near(distance(attacks['attack-deflected'], TARGET), radius),
      !near(attacks['attack-deflected'].position[0], hit.position[0]),
    ],
    'no roll, all holes or no ground spawn nothing': [
      ['attack-no-luck', 'attack-holes', 'attack-no-ground'].every(name => attacks[name] === undefined),
    ],
    'the search tries three points': [
      ops(recordings['attack-holes'], 'TheWorld.Map', 'IsPointNearHole', { entity: 0 }).length === 3,
    ],
  });
  return {
    prefab: snapshot.prefab,
    archive,
    swapBuild,
    ...art,
    idle: clip,
    skins: Object.fromEntries(master.skins.map(({ name }) => [name, `dynamic/${name}.zip`])),
    equip,
    damage,
    uses,
    walkspeedmult,
    shadowLevel,
    tentacle: { prefab: hit.prefab, chance: CHANCE, radius, attempts: 3, sounds: hit.sounds },
    haunt: launchHaunt(master),
    ...clips,
  };
}

function signatures(snapshot) {
  const equip = { parameters: ['EquipmentVisualItem', 'EquipmentArtOwner'], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: new Map(),
    typeImports: profile.typeImports,
    localContracts: {
      fn: { parameters: [], returnType: 'ItemEntity' },
      onequip: equip,
      onunequip: equip,
      NoHoles: { parameters: ['Vec3'], returnType: 'boolean' },
      onattack: { parameters: ['ItemEntity', 'CombatActor', 'CombatInst | undefined'], returnType: 'void' },
    },
  });
}

export default {
  prefab: 'ruins_bat',
  profile,
  config,
  signatures,
  catalogSection: 'equipment',
  catalog: config => ({
    [config.prefab]: { skinArchives: config.skins, maxUses: config.uses, useStep: 1, ground: heldItemGround(config) },
  }),
};
