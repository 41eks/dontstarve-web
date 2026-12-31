import { readFileSync } from 'node:fs';

import { unzipSync } from 'fflate';

import { readBankClips } from './anim-bin.mjs';
import { clipCatalog } from './clip-scan.mjs';
import { bankClips } from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'RabbitHouseInstance';
const GLOW_FILE = 'prefabs/rabbithouse_yule_glow_fx.lua';
/** The glow starts at a random frame of its idle, which is in the skin's archive. */
const animationFrames = {
  idle: bankClips('anim/dynamic/rabbithouse_yule.zip', 'rabbithouse_glowfx').get('idle').entries[0].frames,
};

/**
 * prefabs/rabbithouse.lua fn. The client stops at SetPristine; MasterSim adds the components. Two MasterSim seeds expose
 * MakeLargePropagator's random values; the first records the skins, whose rabbithouse_init_fn spawns the yule skin's
 * fx_prefab (rabbithouse_yule_glow_fx.lua) as a child. The second runs the workable's onhit. util.lua's table helpers
 * and the file's own require of worldsettingsutil.lua and prefabutil.lua (MakePlacer) load in the sandbox.
 */
const profile = {
  file: 'prefabs/rabbithouse.lua',
  requires: ['util'],
  prefabFiles: [GLOW_FILE],
  scenes: standardScenes('rabbithouse', {
    chains: ['blast', 'fire', 'sinking'],
    prefabFiles: [
      'prefabs/rabbithouse.lua',
      'prefabs/veggies.lua',
      'prefabs/manrabbit_tail.lua',
      'prefabs/bunnyman.lua',
      'prefabs/ash.lua',
    ],
    animations: {
      rabbithouse: ['rabbit_house.zip'],
      carrot: ['carrot.zip'],
      manrabbit_tail: ['manrabbit_tail.zip'],
      ashes: ['ash.zip'],
      farm_plant_seeds: ['farm_plant_seeds.zip'],
      manrabbit: ['manrabbit_basic.zip', 'manrabbit_actions.zip', 'manrabbit_attacks.zip'],
    },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    { name: 'master', master: true, seed: 42, skins: true, animationFrames },
    { name: 'master-seed-43', master: true, seed: 43, workCallbacks: [{ setter: 'SetOnWorkCallback', x: 1 }] },
  ],
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
    [instance, '../rabbithouse'],
    ['RabbitHouseChild', '../rabbithouse'],
  ],
};

function ops(recording, entity, target, name, kind = 'call', operations = recording.operations) {
  return operations.filter(
    operation =>
      operation.entity === entity && operation.kind === kind && operation.target === target && operation.name === name,
  );
}

function args(recording, entity, target, name, kind = 'call', operations = recording.operations) {
  const calls = ops(recording, entity, target, name, kind, operations);
  if (calls.length !== 1) {
    throw new Error(
      `Expected one ${target}.${name} on entity ${entity} in ${recording.scenario.name}, found ${calls.length}`,
    );
  }
  return calls[0].args;
}

/** The pristine declarations, which the client and MasterSim make alike before SetPristine. */
function look(recording) {
  const entity = recording.entity;
  const pristine = recording.operations.slice(
    0,
    recording.operations.findIndex(op => op.entity === entity && op.name === 'SetPristine') + 1,
  );
  const call = (target, name) => args(recording, entity, target, name, 'call', pristine);
  const play = call('AnimState', 'PlayAnimation');
  if (play.length !== 2 || play[1] !== true || ops(recording, entity, 'Transform', 'SetFourFaced').length) {
    throw new Error('Expected a looping PlayAnimation and no Transform face mode');
  }
  const [radius, height] = call('Physics', 'SetCapsule');
  const [snowSymbol, snowBuild, snowSource] = call('AnimState', 'OverrideSymbol');
  const [snowLayer] = call('AnimState', 'Hide');
  const tags = ops(recording, entity, 'inst', 'AddTag', 'call', pristine);
  const snowTag = tags.find(
    op => op.source.file === 'standardcomponents.lua' && op.source.line !== tags[0].source.line,
  );
  return {
    bank: call('AnimState', 'SetBank')[0],
    build: call('AnimState', 'SetBuild')[0],
    idleAnimation: play[0],
    facings: 1,
    tags: tags.map(op => op.args[0]),
    physics: { radius, height },
    minimapIcon: call('MiniMapEntity', 'SetIcon')[0],
    snow: { tag: snowTag.args[0], symbol: snowSymbol, build: snowBuild, source: snowSource, layer: snowLayer },
  };
}

/**
 * MakeLargePropagator: flashpoint 45 + random()*10, range 6 + random()*2, heat 6 + random()*3.5. Both seeds must land in
 * those ranges and draw differently, so the TS 'large' preset (which draws its own) is the matching declaration.
 */
function largePropagator(recordings) {
  const ranges = { flashpoint: [45, 10], propagaterange: [6, 2], heatoutput: [6, 3.5] };
  const draws = recordings.map(recording => {
    const value = name => args(recording, recording.entity, 'components.propagator', name, 'write')[0];
    const fixed = ['acceptsheat', 'decayrate', 'damagerange', 'damages'].map(value);
    const draw = Object.fromEntries(Object.keys(ranges).map(name => [name, value(name)]));
    const inRange = Object.entries(ranges).every(
      ([name, [low, span]]) => draw[name] >= low && draw[name] <= low + span,
    );
    if (JSON.stringify(fixed) !== JSON.stringify([true, 0.5, 3, true]) || !inRange) {
      throw new Error(`Expected MakeLargePropagator in ${recording.scenario.name}`);
    }
    return draw;
  });
  if (JSON.stringify(draws[0]) === JSON.stringify(draws[1])) {
    throw new Error('Expected the two MasterSim seeds to draw different propagator values');
  }
  return 'large';
}

/** The mirrored archive of a skin build, as the skin import writes it. */
const skinArchive = build => `dynamic/${build}.zip`;

/**
 * skinprefabs.lua's rabbithouse skins, from each recorded init_fn (prefabskin.lua rabbithouse_init_fn): basic_init_fn's
 * AnimState:SetSkin(skin build, "rabbit_house"), then, unless burnt, SKIN_FX_PREFAB's first fx prefab spawned,
 * entity:SetParent to the house and its "glow" symbol taken from the skin build (OverrideItemSkinSymbol with the house's
 * GUID and the base build as fallback). Any other init_fn operation is unsupported.
 */
function recordedSkins(recording, baseBuild) {
  if (!recording.skins?.length) {
    throw new Error(`Expected the recorded rabbithouse skins in ${recording.scenario.name}`);
  }
  let glow;
  const glowSkins = [];
  const skins = recording.skins.map(({ name, entity, spawned, operations }) => {
    const [setSkin, burntTest, ...rest] = operations;
    if (
      spawned.length ||
      setSkin?.entity !== entity ||
      setSkin.target !== 'AnimState' ||
      setSkin.name !== 'SetSkin' ||
      setSkin.args.length !== 2 ||
      setSkin.args[1] !== baseBuild ||
      burntTest?.entity !== entity ||
      burntTest.name !== 'HasTag' ||
      burntTest.args[0] !== 'burnt'
    ) {
      throw new Error(`Expected ${name}'s init_fn to SetSkin the house over ${baseBuild} and test burnt`);
    }
    const build = setSkin.args[0];
    if (rest.length) {
      const fx = childOf(rest, entity, build, baseBuild, name);
      if (glow && JSON.stringify(glow) !== JSON.stringify(fx)) {
        throw new Error(`Expected every rabbithouse skin fx to be the same child, not ${name}'s`);
      }
      glow = fx;
      glowSkins.push(name);
    }
    return [name, skinArchive(build)];
  });
  if (!glow) {
    throw new Error('Expected a rabbithouse skin with a glow fx child');
  }
  return { skins: Object.fromEntries(skins), glow: { ...glow, skins: glowSkins } };
}

/** The operations of an init_fn after its SetSkin and burnt test: the fx prefab's constructor, spawn and parenting. */
function childOf(operations, parent, build, baseBuild, skin) {
  const spawn = operations.find(op => op.target === 'global' && op.name === 'SpawnPrefab');
  const child = spawn?.args[1]?.entity;
  const own = (target, name, kind = 'call') => {
    const found = operations.filter(
      op => op.entity === child && op.target === target && op.name === name && op.kind === kind,
    );
    if (found.length !== 1) {
      throw new Error(`Expected one ${target}.${name} on ${skin}'s fx child, found ${found.length}`);
    }
    return found[0].args;
  };
  const known = new Set([
    'AddTransform',
    'AddAnimState',
    'AddNetwork',
    'SetBank',
    'SetBuild',
    'PlayAnimation',
    'SetFrame',
    'SetLightOverride',
    'SetFinalOffset',
    'AddTag',
    'SetPristine',
    'persists',
    'SetParent',
    'OverrideItemSkinSymbol',
  ]);
  const unknown = operations.filter(
    op =>
      op !== spawn && !(op.entity === parent && op.kind === 'write' && op.name === 'glow_fx') && !known.has(op.name),
  );
  if (
    child === undefined ||
    unknown.length ||
    operations.some(op => op.entity !== child && op !== spawn && op.entity !== parent)
  ) {
    throw new Error(`Unsupported ${skin} init_fn operations`);
  }
  const [parentRef] = own('entity', 'SetParent');
  const [symbol, skinBuild, source, guid, fallback] = own('AnimState', 'OverrideItemSkinSymbol');
  if (
    parentRef.entity !== parent ||
    skinBuild !== build ||
    symbol !== source ||
    guid !== parent ||
    fallback !== baseBuild ||
    !operations.some(
      op => op.entity === parent && op.kind === 'write' && op.name === 'glow_fx' && op.args[0]?.entity === child,
    )
  ) {
    throw new Error(`Unexpected ${skin} fx child parenting or skin symbol`);
  }
  const play = own('AnimState', 'PlayAnimation');
  return {
    prefab: spawn.args[0],
    bank: own('AnimState', 'SetBank')[0],
    build: own('AnimState', 'SetBuild')[0],
    idleAnimation: play[0],
    loop: play[1] === true,
    // SetFrame(math.random(frames) - 1).
    randomStart: own('AnimState', 'SetFrame')[0] < animationFrames.idle,
    lightOverride: own('AnimState', 'SetLightOverride')[0],
    finalOffset: own('AnimState', 'SetFinalOffset')[0],
    tags: operations.filter(op => op.entity === child && op.name === 'AddTag').map(op => op.args[0]),
    persists: own('inst', 'persists', 'write')[0],
    skinSymbols: [symbol],
  };
}

/**
 * The skin archive among `skins` whose anim.bin holds `bank`: the fx prefab declares no assets of its own. A skin
 * archive with only a build.bin has no banks.
 */
function bankArchive(skins, bank) {
  const found = Object.values(skins).filter(archive => {
    const path = new URL(`../../public/dst/data/anim/${archive}`, import.meta.url);
    return unzipSync(readFileSync(path))['anim.bin'] !== undefined && readBankClips(path, bank).size;
  });
  if (found.length !== 1) {
    throw new Error(`Expected one skin archive with the ${bank} bank, found ${found.length}`);
  }
  return found[0];
}

function config(snapshot) {
  const [client, master, otherSeed] = snapshot.recordings;
  const clientLook = look(client);
  const masterLook = look(master);
  if (JSON.stringify(clientLook) !== JSON.stringify(masterLook)) {
    throw new Error('Expected the client and MasterSim rabbithouse to declare the same look before SetPristine');
  }
  const archives = client.assets.filter(asset => asset.type === 'ANIM').map(asset => asset.path);
  const animation = `anim/${masterLook.build}.zip`;
  if (archives.length !== 1 || archives[0] !== animation) {
    throw new Error('Unsupported rabbithouse animation archive layout');
  }
  const entity = master.entity;
  const call = (target, name) => args(master, entity, target, name);
  const write = (target, name) => args(master, entity, target, name, 'write')[0];
  const [workAction] = call('components.workable', 'SetWorkAction');
  const [workLeft] = call('components.workable', 'SetWorkLeft');
  if (workAction?.name !== 'ACTIONS.HAMMER' || !Number.isSafeInteger(workLeft) || workLeft <= 0) {
    throw new Error('Expected rabbithouse HAMMER work configuration');
  }
  const burntFns = ops(master, entity, 'components.burnable', 'SetOnBurntFn').map(op => op.args[0].name);
  if (JSON.stringify(burntFns) !== JSON.stringify(['DefaultBurntStructureFn'])) {
    throw new Error('Expected MakeMediumBurnable(inst, nil, nil, true)');
  }
  const [burnFx, burnOffset] = call('components.burnable', 'AddBurnFX');
  const [childname, delay, startdelay] = call('components.spawner', 'Configure');
  const [timerName, timerTime, timerEnabled, timerCallback] = call('components.worldsettingstimer', 'AddTimer');
  if (
    write('components.spawner', 'useexternaltimer') !== true ||
    timerCallback?.name !== 'On_Spawner_StartDelay_TimerFinished' ||
    call('components.spawner', 'CancelSpawning').length
  ) {
    throw new Error("Expected WorldSettings_Spawner_SpawnDelay's external timer and a cancelled first spawn");
  }
  const { skins, glow } = recordedSkins(master, masterLook.build);
  const glowArchive = bankArchive(skins, glow.bank);
  // The house's plays are on its own bank; the glow fx's (inst.glow_fx in onhit, and its own glowfn) on the glow bank.
  const glowPlay = play => play.target === 'inst.glow_fx' || play.file === GLOW_FILE;
  const houseClips = clipCatalog({
    plays: snapshot.clipPlays.filter(play => !glowPlay(play)),
    bankClips: readBankClips(new URL(`../../public/dst/data/${animation}`, import.meta.url), masterLook.bank),
    facings: masterLook.facings,
  });
  const glowClips = clipCatalog({
    plays: snapshot.clipPlays.filter(glowPlay),
    bankClips: readBankClips(new URL(`../../public/dst/data/anim/${glowArchive}`, import.meta.url), glow.bank),
    facings: 1,
  });
  if (Object.keys(glowClips.clipsNotInBank).length || glowClips.dynamicClips.length) {
    throw new Error('The rabbithouse glow fx plays an unresolved clip');
  }
  return {
    prefab: snapshot.prefab,
    archive: animation.slice('anim/'.length),
    ...masterLook,
    skins,
    clips: houseClips.clips,
    clipsNotInBank: houseClips.clipsNotInBank,
    dynamicClips: houseClips.dynamicClips,
    glow: { ...glow, archive: glowArchive, buildArchive: `${glow.build}.zip`, clips: glowClips.clips },
    components: ops(master, entity, 'inst', 'AddComponent').map(op => op.args[0]),
    workable: { action: workAction.name.slice('ACTIONS.'.length), workLeft },
    spawner: { childname, delay, ...(startdelay === undefined ? {} : { startdelay }) },
    worldsettingstimer: { name: timerName, time: timerTime, enabled: timerEnabled },
    lunarHail: {
      totalWork: call('components.lunarhailbuildup', 'SetTotalWorkAmount')[0],
      moonGlass: call('components.lunarhailbuildup', 'SetMoonGlassAmount')[0],
    },
    burnable: {
      fxPrefab: burnFx,
      offset: [burnOffset.x, burnOffset.y, burnOffset.z],
      fxLevel: call('components.burnable', 'SetFXLevel')[0],
      burnTime: call('components.burnable', 'SetBurnTime')[0],
    },
    propagator: largePropagator([master, otherSeed]),
    hauntable: { cooldown: write('components.hauntable', 'cooldown') },
    events: ops(master, entity, 'inst', 'ListenForEvent')
      .filter(op => op.source.file === snapshot.file)
      .map(op => op.args[0]),
    tasks: ops(master, entity, 'inst', 'DoTaskInTime')
      .filter(op => op.source.file === snapshot.file)
      .map(op => ({ delay: op.args[0], callback: op.args[1].name })),
  };
}

function signatures(snapshot) {
  const task = { parameters: [instance], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: new Map([
      ['Prefab', { parameters: [], returnType: instance }],
      ['DoTaskInTime', task],
    ]),
    // The WatchWorldState callbacks SpawnCheckCaveDay registers, which no scenario runs.
    localContracts: {
      OnStopCaveDay: task,
      OnAcidRainingChanged: { parameters: [instance, 'boolean'], returnType: 'void' },
      fn: { parameters: [], returnType: instance },
    },
    registrations: [
      {
        target: 'components.inspectable',
        name: 'getstatus',
        kind: 'write',
        parameters: [instance],
        returnType: 'string | undefined',
      },
      {
        target: 'components.spawner',
        name: 'onvacate',
        kind: 'write',
        parameters: [instance, 'RabbitHouseChild | undefined'],
        returnType: 'void',
      },
      {
        target: 'components.workable',
        name: 'SetOnWorkCallback',
        kind: 'call',
        parameters: [
          instance,
          `Parameters<WorkableOnWorkFn<${instance}>>[1]`,
          `Parameters<WorkableOnWorkFn<${instance}>>[2]`,
          `Parameters<WorkableOnWorkFn<${instance}>>[3]`,
        ],
        returnType: 'void',
      },
      {
        target: 'components.workable',
        name: 'SetOnFinishCallback',
        kind: 'call',
        parameters: [instance, `Parameters<WorkableOnFinishFn<${instance}>>[1]`],
        returnType: 'void',
      },
      ...['OnSave', 'OnLoad', 'OnPreLoad'].map(name => ({
        target: 'inst',
        name,
        kind: 'write',
        parameters: [instance, 'EntityPersistData'],
        returnType: 'void',
      })),
    ],
  });
}

export default {
  prefab: 'rabbithouse',
  profile,
  config,
  signatures,
  // The skin import, save converter and building placer read the catalog's row: its art and recorded skins.
  catalog: config => ({
    rabbithouse: { archive: config.archive, idleAnimation: config.idleAnimation, skinArchives: config.skins },
  }),
};
