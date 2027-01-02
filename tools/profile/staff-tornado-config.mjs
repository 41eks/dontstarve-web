import { args, ops, written } from './config-helpers.mjs';
import { floatingConfig, heldItemArt, heldItemGround, launchHaunt } from './held-item.mjs';
import { assertChecks } from './hound-profile.mjs';
import { byName } from './spider-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const file = 'prefabs/staff_tornado.lua';
const skin = 'tornado_stick_crow';
/** The staff stands at the origin and casts at this point, in DST units. */
const TARGET = [10, 0, -20];

/** spellcaster:CastSpell(target, pos, doer) with the staff held by `owner`; tornado is the spawned stand-in. */
const cast = (name, owner, { fields = {}, ...options } = {}) => ({
  name,
  prefab: 'staff_tornado',
  master: true,
  seed: 42,
  spawnStubs: ['tornado'],
  spawnComponents: { tornado: ['knownlocations'] },
  steps: [
    ...(owner ? [{ set: ['inventoryitem', 'owner', 'doer'] }] : []),
    // prefabskin.lua staff_tornado_init_fn and the engine set these on a skinned staff.
    ...Object.entries(fields).map(([name, value]) => ({ set: ['inst', name, value] })),
    { run: ['spellcaster', 'SetSpellFn', 'self', `target:${TARGET}`] },
  ],
  ...options,
});

/** The server's id of a skinned item, passed on as it is. */
const SKIN_ID = 7;

const profile = {
  file,
  scenes: standardScenes('staff_tornado', {
    chains: ['sinking'],
    prefabFiles: [file],
    animations: { tornado_stick: ['tornado_stick.zip'] },
  }),
  // actions.lua 455: the staff copies CASTSPELL's distance for controllers.
  requires: ['class', 'brain', 'behaviourtree', 'util', 'simutil', 'castspell'],
  stubs: {
    castspell: "ACTIONS.CASTSPELL = { kind = 'symbol', name = 'ACTIONS.CASTSPELL', distance = 20 }; return true",
  },
  scenarios: [
    { name: 'client', prefab: 'staff_tornado', master: false, seed: 42 },
    {
      name: 'master',
      prefab: 'staff_tornado',
      master: true,
      seed: 42,
      skins: true,
      equip: {},
      tuning: ['TORNADOSTAFF_USES', 'LAUNCH_SPEED_SMALL', 'HAUNT_CHANCE_ALWAYS', 'HAUNT_TINY'],
    },
    {
      name: 'master-skinned-floating',
      prefab: 'staff_tornado',
      master: true,
      seed: 42,
      equip: { skin },
      floating: true,
    },
    // A player, another holder and no holder at all.
    cast('cast-player', true, {
      doer: { tags: ['player'], name: 'Wilson' },
      fields: { linked_skinname: 'tornado_crow', skin_id: SKIN_ID },
    }),
    cast('cast-creature', true, { doer: { tags: [] } }),
    cast('cast-unheld', false),
  ],
  typeImports: [
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['EquipmentArtOwner', '../equipmentVisual'],
    ['EquipmentVisualItem', '../equipmentVisual'],
    ['PrefabInstance', '../prefabInstance'],
    ['Vector3', 'three'],
  ],
};

function config(snapshot) {
  const recordings = byName(snapshot);
  const { master, 'master-skinned-floating': skinned } = recordings;
  // The file's prefabs share one asset list, so tornado.zip (tornado-config.mjs) is left out of the staff's.
  const client = { ...recordings.client, assets: recordings.client.assets.filter(a => a.path !== 'anim/tornado.zip') };
  const { clip, art, archive, swapBuild, equip, clips } = heldItemArt({
    ...snapshot,
    recordings: [client, master, skinned],
    clipPlays: snapshot.clipPlays.filter(play => play.within === 'staff_fn'),
  });
  const [recordedSkin] = master.skins;
  const linked = recordedSkin.operations.find(op => op.name === 'linked_skinname').args[0];
  const [uses] = args(master, 'components.finiteuses', 'SetMaxUses');
  const spell = name => written(master, 'components.spellcaster', name);
  // What each cast did to the tornado it spawned.
  const casts = ['cast-player', 'cast-creature', 'cast-unheld'].map(name => {
    const recording = recordings[name];
    const [prefab, { entity }, ...skinArgs] = ops(recording, 'global', 'SpawnPrefab', { entity: 0 })[0].args;
    return {
      prefab,
      skinArgs,
      isPlayer: written(recording, 'inst', 'WINDSTAFF_CASTER_ISPLAYER', { entity }),
      position: args(recording, 'Transform', 'SetPosition', { entity }),
      location: args(recording, 'components.knownlocations', 'RememberLocation', { entity }),
      name: ops(recording, 'inst', 'overridepkname', { entity, kind: 'write' }).map(op => op.args[0]),
      pet: ops(recording, 'inst', 'overridepkpet', { entity, kind: 'write' }).map(op => op.args[0]),
      used: ops(recording, 'components.finiteuses', 'Use').map(op => op.args[0]),
    };
  });
  const spawnFraction = casts[0].position[0] / TARGET[0];
  assertChecks('staff_tornado', {
    'one skin, which names the tornado skin it links': [
      master.skins.length === 1,
      recordedSkin.name === skin,
      recordedSkin.operations.find(op => op.name === 'SetSkin').args.join() === `${skin},${art.build}`,
      linked === skin.replace('stick_', ''),
    ],
    'full uses, removed when they run out': [
      uses === master.tuning.TORNADOSTAFF_USES,
      args(master, 'components.finiteuses', 'SetUses')[0] === uses,
      args(master, 'components.finiteuses', 'SetOnFinished')[0].name === 'inst.Remove',
    ],
    'a cast on work or combat targets only': [
      ['canuseontargets', 'canonlyuseonworkable', 'canonlyuseoncombat', 'quickcast'].every(
        name => spell(name) === true,
      ),
    ],
    'each cast spawns a tornado part of the way to its target and wears one use': casts.map(
      ({ prefab, position: [x, y, z], location: [name], used }) =>
        prefab === 'tornado' &&
        name === 'target' &&
        used.join() === '1' &&
        y === 0 &&
        Math.abs(x - TARGET[0] * spawnFraction) < 1e-9 &&
        Math.abs(z - TARGET[2] * spawnFraction) < 1e-9,
    ),
    "the tornado gets the staff's linked skin and skin id": [
      casts[0].skinArgs.join() === `${linked},${SKIN_ID}`,
      casts.slice(1).every(({ skinArgs }) => skinArgs.every(arg => arg?.kind === 'nil')),
    ],
    'only a player caster names the kill': [
      JSON.stringify(casts.map(({ isPlayer, name, pet }) => [isPlayer, name, pet])) ===
        JSON.stringify([
          [true, ['Wilson'], [true]],
          [false, [], []],
          [false, [], []],
        ]),
    ],
  });
  return {
    prefab: snapshot.prefab,
    archive,
    swapBuild,
    ...art,
    idle: clip,
    floating: floatingConfig(skinned, art.floater),
    skins: { [skin]: `dynamic/${skin}.zip` },
    linkedSkins: { [skin]: linked },
    equip,
    spelltype: written(master, 'inst', 'spelltype'),
    uses,
    cast: { prefab: casts[0].prefab, spawnFraction, location: 'target', use: casts[0].used[0] },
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
      staff_fn: { parameters: [], returnType: 'ItemEntity' },
      onequip: equip,
      onunequip: equip,
      getspawnlocation: { parameters: ['ItemEntity', 'PrefabInstance'], returnType: 'Vector3' },
      spawntornado: { parameters: ['ItemEntity', 'PrefabInstance'], returnType: 'void' },
    },
  });
}

export default {
  prefab: 'staff_tornado',
  profile,
  config,
  signatures,
  catalogSection: 'equipment',
  catalog: config => ({
    [config.prefab]: { skinArchives: config.skins, maxUses: config.uses, useStep: 1, ground: heldItemGround(config) },
  }),
};
