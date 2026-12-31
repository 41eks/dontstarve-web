import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const prefab = 'moon_altar';
const stages = [1, 2, 3];
const work = (left, done) => ({ work: ['SetOnWorkCallback', left, done] });
const status = { returns: ['inspectable', 'getstatus'] };
const target = (component, callback, ...parameters) => ({ field: [component, callback, 'self', ...parameters] });
const linkable = target('moonaltarlinktarget', 'canbelinkedfn');
const prototype = callback => target('prototyper', callback);
const checkPiece = piece => target('repairable', 'checkmaterialfn', `item:${piece}:`);
const slot = piece => target('repairable', 'onrepaired', 'self', `item:${piece}:`);
const load = data => ({ call: ['OnLoad', data] });
const postPass = { call: ['OnLoadPostPass'] };
const hammer = { work: ['SetOnFinishCallback'] };
const lootScenario = { lootEntities: true, position: [10, 0, 20], spawnStubs: ['collapse_small', 'moon_fissure'] };

const profile = {
  file: 'prefabs/moon_altar.lua',
  requires: ['util'],
  clipDomains: () => ({
    anim: ['idle1'],
    'GetStageAnim(inst, "place")': ['place1'],
    'GetStageAnim(inst, "idle")': stages.map(stage => `idle${stage}`),
    'GetStageAnim(inst, "hit_inactive")': stages.map(stage => `hit_inactive${stage}`),
  }),
  scenes: standardScenes('moon_altar', {
    chains: ['blast', 'sinking'],
    clock: { phase: 'day' },
    light: 1,
    prefabFiles: ['prefabs/moon_altar.lua', 'prefabs/moon_altar_pieces.lua', 'prefabs/moon_fissure.lua'],
    animations: {
      moon_altar: ['moon_altar.zip'],
      moon_fissure: ['moon_fissure.zip'],
      moon_altar_pieces: ['moon_altar_pieces.zip'],
    },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master-stage-one',
      master: true,
      seed: 42,
      taskHandles: true,
      lunarHailWorkable: true,
      tuning: ['LIGHTNING_DAMAGE', 'MOONROCKSHELL_CHANCE'],
      steps: [
        { taskAt: 0 },
        status,
        linkable,
        { event: ['on_fissure_socket'] },
        work(1, 1),
        { periodic: true, time: 0.1 },
        { call: ['OnEntitySleep'] },
        { call: ['OnEntityWake'], time: 1 },
        { periodic: true, time: 1.1 },
        { call: ['OnLoad'] },
        load({}),
        postPass,
        { save: true },
      ],
    },
    {
      name: 'master-assembly',
      master: true,
      seed: 42,
      ...lootScenario,
      taskHandles: true,
      animationLength: 10 / 30,
      currentAnimationTime: 0.1,
      steps: [
        checkPiece('moon_altar_idol'),
        checkPiece('moon_altar_seed'),
        slot('moon_altar_seed'),
        status,
        linkable,
        work(1, 1),
        checkPiece('moon_altar_seed'),
        checkPiece('moon_altar_idol'),
        slot('moon_altar_idol'),
        status,
        linkable,
        prototype('onturnon'),
        { task: true },
        prototype('onactivate'),
        { set: ['prototyper', 'on', true] },
        work(2, 1),
        { set: ['prototyper', 'on', false] },
        prototype('onturnoff'),
        work(1, 1),
        { save: true },
        work(0, 1),
        hammer,
      ],
    },
    {
      name: 'master-stage-two-load-and-hammer',
      master: true,
      seed: 44,
      ...lootScenario,
      steps: [{ populating: true }, load({ stage: 2 }), load({ stage: 2 }), postPass, { save: true }, hammer],
    },
    {
      name: 'master-linked-placement',
      master: true,
      seed: 42,
      occupant: { prefab: 'moon_altar_cosmic', position: [8, 0, 0], registerDevice: true },
      steps: [
        target('moonaltarlinktarget', 'onfoundotheraltarfn'),
        target('moonaltarlinktarget', 'onfoundotheraltarfn', 'occupant'),
        { event: ['calling_moon_relics', { caller: 'occupant' }], world: true },
        slot('moon_altar_seed'),
        slot('moon_altar_idol'),
        { set: ['moonaltarlinktarget', 'link', true] },
        target('moonaltarlinktarget', 'onlinkfn', true),
        linkable,
        { set: ['moonaltarlinktarget', 'link'] },
        target('moonaltarlinktarget', 'onlinkbrokenfn', true),
        { save: true },
      ],
    },
    {
      name: 'master-populating-forced',
      master: true,
      seed: 42,
      state: { issnowcovered: true },
      lunarHailWorkable: true,
      findEntities: [{ position: [3, 0, 0], tags: ['moon_device'] }],
      occupant: { prefab: 'wilson', combat: true },
      steps: [
        { taskAt: 0 },
        { populating: true },
        load({ stage: 3, force_on: true }),
        postPass,
        prototype('onturnoff'),
        { set: ['moonaltarlinktarget', 'link', true] },
        target('moonaltarlinktarget', 'onlinkfn', true),
        { set: ['workable', 'workleft', 2] },
        { ...work(2, 1), worker: 'occupant' },
        { save: true },
      ],
    },
    {
      name: 'master-populating-orphaned',
      master: true,
      seed: 42,
      steps: [
        { populating: true },
        load({ stage: 3, force_on: true }),
        postPass,
        { save: true },
        prototype('onturnon'),
        prototype('onturnoff'),
        { set: ['moonaltarlinktarget', 'link', true] },
        target('moonaltarlinktarget', 'onlinkfn', true),
        { set: ['moonaltarlinktarget', 'link'] },
        target('moonaltarlinktarget', 'onlinkbrokenfn', true),
        prototype('onactivate'),
        { set: ['moonaltarlinktarget', 'link', true] },
        target('moonaltarlinktarget', 'onlinkfn', true),
        work(2, 1),
      ],
    },
  ].map(scenario => ({ worldComponents: {}, ...scenario })),
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    ['PrefabInstance', '../prefabInstance'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
  ],
};

function config(snapshot) {
  const [client, initial, assembly, stageTwo, , forced] = snapshot.recordings;
  if (
    snapshot.recordings.some(
      recording => ops(recording, 'inst', 'SetStateGraph').length || ops(recording, 'inst', 'SetBrain').length,
    )
  ) {
    throw new Error('Record the new moon_altar graph or brain before generating its config');
  }
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [idleAnimation, loop] = args(client, 'AnimState', 'PlayAnimation');
  const archivePath = `anim/${build}.zip`;
  const archives = animAssets(client);
  if (bank !== build || !archives.includes(archivePath)) {
    throw new Error('Expected the moon_altar bank and build in one declared archive');
  }
  const clipFacings = facings(client);
  const { clips, clipsNotInBank, dynamicClips } = snapshotClips(snapshot, archivePath, bank, clipFacings);
  const clipLengths = clipSeconds(bankClips(archivePath, bank), prefab);
  for (const recording of snapshot.recordings) {
    const played = [...ops(recording, 'AnimState', 'PlayAnimation'), ...ops(recording, 'AnimState', 'PushAnimation')];
    for (const {
      args: [clip],
      source,
    } of played) {
      if (
        !Object.hasOwn(clips, clip) ||
        !snapshot.clipPlays.some(play => play.file === source.file && play.line === source.line && play.clip === clip)
      ) {
        throw new Error(`Unaccounted moon_altar clip ${clip} at ${source.file}:${source.line}`);
      }
    }
  }
  const soundTasks = ops(assembly, 'inst', 'DoTaskInTime').filter(op => op.args[1].name === 'StartPrototyperSound');
  if (
    soundTasks.length !== 1 ||
    soundTasks[0].args[0] !== clipLengths.place3 - assembly.scenario.currentAnimationTime
  ) {
    throw new Error('The delayed sound scenario must use the length of place3 from the bank');
  }
  const [action] = args(initial, 'components.workable', 'SetWorkAction');
  const [maxWork] = args(initial, 'components.workable', 'SetMaxWork');
  const accepted = ops(assembly, 'components.repairable', 'checkmaterialfn', { kind: 'return' }).map(op => op.args);
  if (action.name !== 'ACTIONS.HAMMER' || maxWork !== stages.length) {
    throw new Error('Unexpected moon_altar hammer configuration');
  }
  if (JSON.stringify(accepted) !== JSON.stringify([[false, 'WRONGPIECE'], [true], [false, 'WRONGPIECE'], [true]])) {
    throw new Error('Unexpected moon_altar repair validation');
  }
  const stageLoot = firstArgs(ops(assembly, 'components.lootdropper', 'SetLoot'));
  const drops = [assembly, stageTwo].map(recording => ops(recording, 'components.lootdropper', 'SpawnLootPrefab'));
  const [x, y, z] = lootScenario.position;
  if (
    drops.some(
      (list, index) =>
        JSON.stringify(firstArgs(list)) !== JSON.stringify(stageLoot[index === 0 ? 2 : 1]) ||
        list.some(({ args: [, point] }) => {
          const dx = point.x - x;
          const dz = point.z - z;
          return point.y !== y || [dx, dz].some(offset => !Number.isInteger(offset) || Math.abs(offset) > 1);
        }),
    ) ||
    JSON.stringify(drops[0].slice(0, 2).map(op => op.args[1])) === JSON.stringify(drops[1].map(op => op.args[1]))
  ) {
    throw new Error('Expected seed-dependent loot positions within the Lua integer scatter range');
  }
  const [falloff] = args(client, 'Light', 'SetFalloff');
  const [radius] = args(client, 'Light', 'SetRadius');
  const [intensity] = args(client, 'Light', 'SetIntensity');
  const [flickerPeriod, , flickerInitialDelay] = args(client, 'inst', 'DoPeriodicTask');
  const [physicsRadius, physicsHeight] = args(client, 'Physics', 'SetCapsule');
  const [linkSearchX, linkSearchY, linkSearchZ, linkSearchRadius, , , linkSearchTags] = args(
    forced,
    'global',
    'FindEntities',
    { entity: 0 },
  );
  if (linkSearchX || linkSearchY || linkSearchZ) {
    throw new Error('Expected the post-pass query at the scenario origin');
  }
  return {
    archive: archiveName(archivePath),
    archives: archives.map(archiveName),
    bank,
    build,
    facings: clipFacings,
    idleAnimation,
    loop: loop ?? false,
    clips,
    clipsNotInBank,
    dynamicClips,
    clipSeconds: clipLengths,
    physics: { radius: physicsRadius, height: physicsHeight },
    tags: tags(client),
    minimap: {
      icon: args(client, 'MiniMapEntity', 'SetIcon')[0],
      priority: args(client, 'MiniMapEntity', 'SetPriority')[0],
    },
    snow: {
      override: args(client, 'AnimState', 'OverrideSymbol'),
      layer: args(client, 'AnimState', 'Hide')[0],
    },
    light: {
      radius,
      falloff,
      intensity,
      colour: args(client, 'Light', 'SetColour'),
      clientModulation: args(client, 'Light', 'EnableClientModulation')[0],
      flickerPeriod,
      flickerInitialDelay,
    },
    scrapbook: {
      animation: written(initial, 'inst', 'scrapbook_anim'),
      specialInfo: written(initial, 'inst', 'scrapbook_specialinfo'),
    },
    components: firstArgs(ops(initial, 'inst', 'AddComponent')),
    workable: {
      action: action.name.slice('ACTIONS.'.length),
      maxWork,
      workLeft: ops(initial, 'components.workable', 'workleft', { kind: 'write' }).at(-1).args[0],
      saveState: written(initial, 'components.workable', 'savestate'),
    },
    repairable: {
      material: written(initial, 'components.repairable', 'repairmaterial'),
      noAnnounce: written(initial, 'components.repairable', 'noannounce'),
      wrongPiece: accepted[0][1],
    },
    initialStage: written(initial, 'inst', '_stage'),
    initialForceOn: written(initial, 'inst', '_force_on'),
    stages: stages.map((stage, index) => ({
      stage,
      loot: stageLoot[index],
      idle: clips[`idle${stage}`].name,
      place: clips[`place${stage}`].name,
      hit: clips[`hit_inactive${stage}`].name,
    })),
    link: {
      radius: written(initial, 'components.moonaltarlinktarget', 'link_radius'),
      postPassRadius: linkSearchRadius,
      postPassTags: linkSearchTags,
    },
    haunt: args(initial, 'components.hauntable', 'SetHauntValue')[0],
    technology: written(assembly, 'components.prototyper', 'trees'),
    sounds: written(initial, 'inst', '_sounds'),
    tuning: initial.tuning,
  };
}

function signatures(snapshot) {
  const instance = 'PrefabInstance';
  const signature = (target, name, parameters, returnType = 'void') => ({
    target,
    name,
    kind: 'write',
    parameters,
    returnType,
  });
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance, [['DoTaskInTime', { parameters: [instance], returnType: 'void' }]]),
    registrations: [
      ...persistRegistrations(instance),
      ...workableRegistrations(instance),
      ...['OnLoadPostPass', 'OnEntitySleep', 'OnEntityWake'].map(name => signature('inst', name, [instance])),
      signature('inst', 'displaynamefn', [instance], 'string'),
      signature('inst', 'set_stage_fn', [instance, 'number | undefined']),
      signature('components.inspectable', 'getstatus', [instance], 'string | undefined'),
      signature(
        'components.repairable',
        'checkmaterialfn',
        [instance, '{ readonly prefab: string }'],
        'true | [false, "WRONGPIECE"]',
      ),
      signature('components.repairable', 'onrepaired', [instance, 'unknown', '{ readonly prefab: string }']),
      signature('components.moonaltarlinktarget', 'canbelinkedfn', [instance], 'boolean'),
      signature('components.moonaltarlinktarget', 'onfoundotheraltarfn', [instance, `${instance} | undefined`]),
      ...['onlinkfn', 'onlinkbrokenfn'].map(name =>
        signature('components.moonaltarlinktarget', name, [instance, instance]),
      ),
      ...['onturnon', 'onturnoff', 'onactivate'].map(name => signature('components.prototyper', name, [instance])),
    ],
    localContracts: {
      fn: { parameters: [], returnType: instance },
      OnUpdateFlicker: { parameters: [instance, 'number'], returnType: 'void' },
      GetStageAnim: { parameters: [instance, 'string'], returnType: 'string' },
      addprototyper: { parameters: [instance], returnType: 'void' },
      spawn_loot_apart: { parameters: [instance, 'number | undefined'], returnType: 'void' },
      AddRepairable: { parameters: [instance], returnType: 'void' },
      moon_altar_common_postinit: { parameters: [instance], returnType: 'void' },
      moon_altar_master_postinit: { parameters: [instance], returnType: 'void' },
    },
  });
}

export default {
  prefab,
  profile,
  config,
  signatures,
  catalog: ({ archive, idleAnimation }) => ({ [prefab]: { archive, idleAnimation } }),
};
