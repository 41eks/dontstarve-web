import { isDeepStrictEqual } from 'node:util';

import { args, bankClips, facings, firstArgs, ops, tags, written } from './config-helpers.mjs';
import { clipCatalog } from './clip-scan.mjs';
import { floatingEffects, heldItemGround, launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const EXPLODE_FX = 'bomb_lunarplant_explode_fx';

const tuning = [
  'BOMB_LUNARPLANT_RANGE',
  'BOMB_LUNARPLANT_PLANAR_DAMAGE',
  'STACK_SIZE_SMALLITEM',
  'LAUNCH_SPEED_SMALL',
  'HAUNT_CHANCE_ALWAYS',
  'HAUNT_TINY',
];

const engineObjects = { AnimState: ['SetHighlightColour', 'OverrideMultColour', 'SetSymbolBloom'], Physics: ['Stop'] };
const componentMethods = {
  complexprojectile: ['SetHorizontalSpeed', 'SetGravity', 'SetLaunchOffset', 'SetOnLaunch', 'SetOnHit'],
  weapon: ['SetRange'],
};
/** What the thrown scenarios run for real: the projectile's flight and the explosion it ends in. */
const thrown = {
  master: true,
  seed: 42,
  engineObjects,
  componentMethods,
  sourceComponents: ['complexprojectile', 'damagetypebonus', 'explosive', 'planardamage'],
  instanceMethods: ['ForceFacePoint'],
  taskHandles: true,
  removeInvalidates: true,
  // A world without docks.
  worldComponents: {},
};
/** A combat target inside the blast, as explosive.lua reads it. */
const victim = target => ({
  workable: false,
  dead: false,
  components: { combat: { returns: { CanBeAttacked: true, GetAttacked: true, SuggestTarget: true } } },
  ...target,
});

const profile = {
  file: 'prefabs/bomb_lunarplant.lua',
  scenes: standardScenes('bomb_lunarplant', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/bomb_lunarplant.lua'],
    animations: { bomb_lunarplant: ['bomb_lunarplant.zip'] },
  }),
  // explosive.lua's camera flash walks AllPlayers; no player is near enough to see it.
  // sourcemodifierlist.lua asks whether a bonus's source is an entity: here it is always the bomb itself.
  stubs: {
    'bomb_lunarplant/engine':
      'AllPlayers = {} EntityScript = { is_instance = function(source) return source.entity ~= nil end }',
  },
  scenarios: [
    { name: 'client', master: false, seed: 42, engineObjects, componentMethods },
    { name: 'master', master: true, seed: 42, skins: true, equip: {}, tuning, engineObjects, componentMethods },
    { name: 'master-floating', master: true, seed: 42, floating: true, engineObjects, componentMethods },
    {
      // A player throws it 6 units along +x among a creature, a player and a boulder.
      name: 'master-thrown',
      ...thrown,
      findEntities: [
        victim({ tags: ['monster'] }),
        victim({ tags: ['player'] }),
        {
          components: { workable: { returns: { CanBeWorked: true, WorkedBy: true } } },
        },
      ],
      steps: [{ component: ['complexprojectile', 'Launch', 'point:6,0,0', 'entity:player'] }, { fly: 60 }],
    },
    {
      // The attacker is no player: SetAttacker, and players in the blast are hit too.
      name: 'master-thrown-creature',
      ...thrown,
      findEntities: [victim({ tags: ['player'] })],
      steps: [{ component: ['complexprojectile', 'Launch', 'point:6,0,0', 'entity:monster'] }, { fly: 60 }],
    },
    {
      // Thrown without landing: the spin reaches its full colour at FX_TICKS and cancels its task.
      name: 'master-spin',
      ...thrown,
      steps: [
        { component: ['complexprojectile', 'Launch', 'point:6,0,0', 'entity:player'] },
        ...Array.from({ length: 27 }, () => ({ periodic: true })),
      ],
    },
    {
      name: 'client-spin',
      master: false,
      seed: 42,
      engineObjects,
      componentMethods,
      taskHandles: true,
      steps: [{ event: ['spinticksdirty'] }],
    },
    { name: 'explode-fx-client', prefab: EXPLODE_FX, master: false, seed: 42, engineObjects },
    { name: 'explode-fx', prefab: EXPLODE_FX, master: true, seed: 42, engineObjects, runTasks: [0] },
  ],
  typeImports: [
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['EquipmentArtOwner', '../equipmentVisual'],
    ['EquipmentVisualItem', '../equipmentVisual'],
    ['PrefabInstance', '../prefabInstance'],
  ],
};

const find = (snapshot, name) => {
  const recording = snapshot.recordings.find(({ scenario }) => scenario.name === name);
  if (!recording) {
    throw new Error(`Missing ${name} recording`);
  }
  return recording;
};

function expect(actual, expected, what) {
  if (!isDeepStrictEqual(actual, expected)) {
    throw new Error(`Unexpected bomb_lunarplant ${what}: ${JSON.stringify(actual)}`);
  }
}

/** The one entity the prefab file's own SpawnPrefab or CreateEntity made and that plays `clip`. */
function childPlaying(recording, clip) {
  const play = recording.operations.find(
    op => op.entity !== recording.entity && op.name === 'PlayAnimation' && op.args[0] === clip,
  );
  if (!play) {
    throw new Error(`No child of the bomb plays ${clip}`);
  }
  return play.entity;
}

/** UpdateSpin's colours in order: each tick's highlight and the opacity OverrideMultColour sets with it. */
const spinColours = recording => {
  const highlights = ops(recording, 'AnimState', 'SetHighlightColour').map(op => op.args);
  const colours = ops(recording, 'AnimState', 'OverrideMultColour').map(op => op.args);
  return highlights.map(([r, g, b, a], i) => {
    expect([r, g, b, a, colours[i].slice(0, 3)], [r, r, r, 0, [1, 1, 1]], 'spin colour');
    expect(colours[i][3], r, 'spin opacity');
    return r;
  });
};

function config(snapshot) {
  const client = find(snapshot, 'client');
  const master = find(snapshot, 'master');
  const flown = find(snapshot, 'master-thrown');
  const byCreature = find(snapshot, 'master-thrown-creature');
  const spin = find(snapshot, 'master-spin');
  const fx = find(snapshot, 'explode-fx');
  const t = master.tuning;
  if (master.skins.length) {
    throw new Error('bomb_lunarplant has no skins in skinprefabs.lua');
  }

  // fn: ground art, tags and floater, alike on the client and the MasterSim.
  const pristine = recording => ({
    bank: args(recording, 'AnimState', 'SetBank')[0],
    build: args(recording, 'AnimState', 'SetBuild')[0],
    play: args(recording, 'AnimState', 'PlayAnimation'),
    tags: tags(recording),
    size: args(recording, 'components.floater', 'SetSize')[0],
    verticalOffset: args(recording, 'components.floater', 'SetVerticalOffset')[0],
    scale: args(recording, 'components.floater', 'SetScale')[0],
  });
  expect(pristine(client), pristine(master), 'client presentation');
  const { bank, build, play, tags: allTags, ...floater } = pristine(master);
  const [idle, loop = false] = play;
  expect(ops(master, 'components.floater', 'SetBankSwapOnFloat').length, 0, 'floating bank swap');
  expect(ops(master, 'Transform', 'SetTwoFaced').length, 1, 'facing');

  // onequip / onunequip, on the wearer.
  const owner = (target, name) =>
    master.operations.filter(op => op.entity !== master.entity && op.target === target && op.name === name);
  const [[symbol, swapBuild, sourceSymbol]] = owner('AnimState', 'OverrideSymbol').map(op => op.args);
  const [showOnEquip, showOnUnequip] = firstArgs(owner('AnimState', 'Show'));
  const [hideOnEquip, hideOnUnequip] = firstArgs(owner('AnimState', 'Hide'));
  expect(swapBuild, build, 'held build');

  const offset = args(master, 'components.complexprojectile', 'SetLaunchOffset')[0];
  const [attackRange, hitRange] = args(master, 'components.weapon', 'SetRange');
  const projectile = {
    speed: args(master, 'components.complexprojectile', 'SetHorizontalSpeed')[0],
    gravity: args(master, 'components.complexprojectile', 'SetGravity')[0],
    launchOffset: [offset.x, offset.y, offset.z],
  };

  // onthrown: the spinning clip, the toss sound, the projectile body and the spin core that follows the bomb.
  const [spinClip, spinLoop] = ops(flown, 'AnimState', 'PlayAnimation')[1].args;
  const [throwSound, throwSoundName] = args(flown, 'SoundEmitter', 'PlaySound');
  expect(ops(flown, 'SoundEmitter', 'KillSound').at(-1).args, [throwSoundName], 'killed sound');
  const last = name => ops(flown, 'Physics', name).at(-1).args;
  const core = childPlaying(flown, 'spin_idle');
  const [, followSymbol, , , , layered] = args(flown, 'Follower', 'FollowSymbol', { entity: core });
  expect(layered, true, 'spin core follower');
  const colours = spinColours(spin);
  const maxColour = colours.at(-1);
  // Launch's UpdateSpin(inst, 0) shows 3 ticks; every later tick adds one until FX_TICKS ends the task.
  const startTicks = 3;
  const fxTicks = startTicks + colours.length - 1;
  colours.forEach((k, i) => {
    const ratio = (startTicks + i) / fxTicks;
    if (Math.abs(k - (i === colours.length - 1 ? maxColour : ratio * ratio * maxColour)) > 1e-12) {
      throw new Error(`Unexpected bomb_lunarplant spin colour ${k} at tick ${startTicks + i}`);
    }
  });
  expect(ops(spin, 'task', 'Cancel').length, 1, 'spin task cancellation');

  // OnHit: planar damage only, in the tuned range, then the explosion fx where the bomb was.
  const hits = flown.operations.filter(op => op.name === 'GetAttacked');
  expect(
    hits.map(op => op.args.slice(1)),
    [[0, { kind: 'nil' }, { kind: 'nil' }, { planar: t.BOMB_LUNARPLANT_PLANAR_DAMAGE }]],
    'PVP blast hits',
  );
  expect(byCreature.operations.filter(op => op.name === 'GetAttacked').length, 1, 'creature blast hits');
  const [search] = flown.operations.filter(op => op.name === 'FindEntities');
  expect(search.args[3], t.BOMB_LUNARPLANT_RANGE, 'blast range');
  const [[, buildingDamage]] = flown.operations.filter(op => op.name === 'WorkedBy').map(op => op.args);
  const spawned = flown.operations
    .filter(op => op.target === 'global' && op.name === 'SpawnPrefab')
    .map(op => op.args[0]);
  expect(spawned, [EXPLODE_FX], 'explosion spawns');

  // Every clip the file plays comes from the one bank.
  const clips = clipCatalog({
    plays: snapshot.clipPlays,
    bankClips: bankClips(`anim/${build}.zip`, bank),
    facings: facings(master),
  });
  if (Object.keys(clips.clipsNotInBank).length || clips.dynamicClips.length) {
    throw new Error(`bomb_lunarplant plays an unresolved clip: ${JSON.stringify(clips)}`);
  }

  const [explodeClip] = args(fx, 'AnimState', 'PlayAnimation');
  const [fxSymbol, fxBuild, fxSource] = args(fx, 'AnimState', 'OverrideSymbol');
  const cloudBank = bankClips(`anim/${fxBuild}.zip`, fxBuild);
  if (!cloudBank.has(fxSource)) {
    throw new Error(`${fxBuild} has no ${fxSource}`);
  }
  return {
    prefab: snapshot.prefab,
    archive: `${build}.zip`,
    swapBuild,
    bank,
    build,
    idle,
    loop,
    tags: allTags,
    floater,
    effects: floatingEffects(find(snapshot, 'master-floating')),
    equip: { symbol, sourceSymbol, showOnEquip, showOnUnequip, hideOnEquip, hideOnUnequip },
    equipstack: written(master, 'components.equippable', 'equipstack'),
    weapon: { damage: args(master, 'components.weapon', 'SetDamage')[0], attackRange, hitRange },
    reticule: {
      ease: written(master, 'components.reticule', 'ease'),
      twinstickcheckscheme: written(master, 'components.reticule', 'twinstickcheckscheme'),
      twinstickmode: written(master, 'components.reticule', 'twinstickmode'),
      twinstickrange: written(master, 'components.reticule', 'twinstickrange'),
    },
    projectile,
    thrown: {
      clip: spinClip,
      loop: spinLoop,
      lightOverride: args(flown, 'AnimState', 'SetLightOverride')[0],
      sound: throwSound,
      soundName: throwSoundName,
      mass: last('SetMass')[0],
      friction: last('SetFriction')[0],
      damping: last('SetDamping')[0],
      collisionGroup: last('SetCollisionGroup')[0],
      collisionMask: last('SetCollisionMask'),
      capsule: last('SetCapsule'),
    },
    spin: { startTicks, fxTicks, maxColour, core: { clip: 'spin_idle', followSymbol, layered } },
    explosion: {
      range: t.BOMB_LUNARPLANT_RANGE,
      planarDamage: t.BOMB_LUNARPLANT_PLANAR_DAMAGE,
      damage: 0,
      buildingDamage,
      fx: {
        prefab: EXPLODE_FX,
        archives: [`${build}.zip`, `${fxBuild}.zip`],
        clip: explodeClip,
        tags: tags(fx),
        symbolBloom: firstArgs(ops(fx, 'AnimState', 'SetSymbolBloom')),
        symbolLightOverrides: Object.fromEntries(ops(fx, 'AnimState', 'SetSymbolLightOverride').map(op => op.args)),
        override: { symbol: fxSymbol, build: fxBuild, source: fxSource },
        sound: args(fx, 'SoundEmitter', 'PlaySound')[0],
      },
    },
    haunt: launchHaunt(master),
    ...clips,
  };
}

function signatures(snapshot) {
  const equip = { parameters: ['EquipmentVisualItem', 'EquipmentArtOwner'], returnType: 'void' };
  const item = { parameters: ['ItemEntity'], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: new Map(),
    typeImports: profile.typeImports,
    localContracts: {
      fn: { parameters: [], returnType: 'ItemEntity' },
      fxfn: { parameters: [], returnType: 'PrefabInstance' },
      onequip: equip,
      onunequip: equip,
      OnHit: {
        parameters: ['ItemEntity', 'PrefabInstance | undefined', 'PrefabInstance | undefined'],
        returnType: 'void',
      },
      UpdateSpin: { parameters: ['ItemEntity', 'number'], returnType: 'void' },
      CreateSpinCore: { parameters: [], returnType: 'PrefabInstance' },
      OnSpinTicksDirty: item,
      onthrown: { parameters: ['ItemEntity', 'PrefabInstance | undefined'], returnType: 'void' },
      ReticuleTargetFn: { parameters: [], returnType: 'unknown' },
      PlayExplodeSound: { parameters: ['PrefabInstance'], returnType: 'void' },
    },
  });
}

export default {
  prefab: 'bomb_lunarplant',
  profile,
  config,
  signatures,
  catalogSection: 'equipment',
  catalog: config => ({
    [config.prefab]: { skinArchives: {}, ground: heldItemGround(config) },
  }),
};
