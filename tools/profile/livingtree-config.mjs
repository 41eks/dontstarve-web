import {
  animAssets,
  archiveName,
  args,
  bankClips as readClips,
  clipSeconds,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  tags as prefabTags,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'LivingTreeInstance';
const finish = { setter: 'SetOnFinishCallback', x: -1 };
const tuning = ['LUNARHAIL_BUILDUP_DECAY_TICK_TIME', 'LUNARHAIL_BUILDUP_DECAY_RATE'];

const profile = {
  file: 'prefabs/livingtree.lua',
  scenes: standardScenes('livingtree', {
    chains: ['blast', 'fire'],
    prefabFiles: ['prefabs/livingtree.lua', 'prefabs/charcoal.lua', 'prefabs/livinglog.lua', 'prefabs/ash.lua'],
    animations: {
      evergreen_living_wood: ['evergreen_living_wood.zip'],
      charcoal: ['charcoal.zip'],
      livinglog: ['livinglog.zip'],
      ashes: ['ash.zip'],
    },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    { name: 'master', master: true, seed: 42, tuning },
    {
      name: 'master-snow-buildup',
      master: true,
      seed: 43,
      offlineSkins: true,
      state: { issnowcovered: true },
      lunarHailWorkable: true,
    },
    {
      name: 'master-burnt',
      master: true,
      seed: 44,
      online: true,
      instanceCalls: [['OnLoad', { burnt: true }]],
      runTasks: [0.5],
      workCallbacks: [finish],
    },
    {
      name: 'master-stump',
      master: true,
      seed: 45,
      instanceCalls: [['OnLoad', { stump: true }]],
      workCallbacks: [finish],
    },
    {
      name: 'master-fall-right',
      master: true,
      seed: 46,
      workCallbacks: [{ setter: 'SetOnWorkCallback', tag: 'beaver', x: -1 }, finish],
      runWorkTasks: [0.4],
    },
    {
      name: 'master-fall-left',
      master: true,
      seed: 47,
      lunarHailWorkable: true,
      workCallbacks: [
        { setter: 'SetOnWorkCallback', tag: 'playerghost', x: 1 },
        { ...finish, x: 1 },
      ],
    },
    { name: 'master-hallowed-nights', master: true, seed: 48, specialEvent: 'hallowed_nights' },
  ],
  typeImports: [
    [instance, '../livingtree'],
    ['Worker', '../../../componets/src/workable'],
    ['EntityPersistData', '../saveRecord'],
  ],
};

function config(snapshot) {
  const [client, master, snow, burnt, stump, fallRight, fallLeft, halloween] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation] = animAssets(client);
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  if (
    animation !== `anim/${bank}.zip` ||
    bank !== build ||
    loop !== true ||
    ops(client, 'Transform', 'SetFourFaced').length ||
    ops(client, 'Transform', 'SetEightFaced').length
  ) {
    throw new Error('Unsupported livingtree art layout');
  }
  const [snowSymbol, snowBuild, snowSource] = args(client, 'AnimState', 'OverrideSymbol');
  const snowLayer = args(client, 'AnimState', 'Hide')[0];
  const snowTag = client.operations.find(
    op => op.name === 'AddTag' && op.source.file === 'standardcomponents.lua' && op.args[0] !== 'blocker',
  ).args[0];
  const buildup = recording => ops(recording, 'AnimState', 'OverrideSymbol').at(1).args[2];
  const tags = prefabTags(client);
  const icon = recording => ops(recording, 'MiniMapEntity', 'SetIcon').at(-1).args[0];
  const work = (recording, expectedAction, index = 0) => {
    const [{ name }] = ops(recording, 'components.workable', 'SetWorkAction')[index].args;
    if (name !== `ACTIONS.${expectedAction}`) {
      throw new Error(`Unexpected livingtree work action ${name}`);
    }
    return { action: expectedAction, count: ops(recording, 'components.workable', 'SetWorkLeft').at(index).args[0] };
  };
  const burnable = (recording, index) => {
    const [prefab, offset, follow] = ops(recording, 'components.burnable', 'AddBurnFX')[index].args;
    if (prefab !== 'fire' || follow.kind !== 'nil' || [offset.x, offset.y, offset.z].some(axis => axis !== 0)) {
      throw new Error('Expected livingtree fire at the foot with no follow symbol');
    }
    return {
      prefab,
      offset,
      time: ops(recording, 'components.burnable', 'SetBurnTime')[index].args[0],
      level: ops(recording, 'components.burnable', 'SetFXLevel').at(index === 0 ? 0 : -1).args[0],
    };
  };
  const cooldown = recording => ops(recording, 'components.hauntable', 'cooldown', { kind: 'write' }).at(-1).args[0];
  const [normalLoot] = args(master, 'components.lootdropper', 'SetLoot');
  const [chancePrefab, chance] = args(snow, 'components.lootdropper', 'AddChanceLoot');
  if (
    ops(master, 'components.lootdropper', 'AddChanceLoot').length ||
    JSON.stringify(args(burnt, 'components.lootdropper', 'AddChanceLoot')) !== JSON.stringify([chancePrefab, chance])
  ) {
    throw new Error('Unexpected livingtree reskin-tool loot condition');
  }
  const [mode, duration, speed, scale, source, radius] = args(fallRight, 'global', 'ShakeAllCameras', { entity: 0 });
  if (mode !== 0 || source.entity !== fallRight.entity) {
    throw new Error('Expected full camera shake centered on the livingtree');
  }
  const delay = (recording, callback) =>
    ops(recording, 'inst', 'DoTaskInTime').find(op => op.args[1]?.name === callback).args[0];
  const fx = ops(fallRight, 'components.lootdropper', 'DropLoot').at(-1).args[0];
  const leftDrop = ops(fallLeft, 'components.lootdropper', 'DropLoot').at(-1).args[0];
  if (!(fx.x > 0) || leftDrop.x !== -fx.x || fx.y !== 0 || fx.z !== 0 || leftDrop.y !== 0 || leftDrop.z !== 0) {
    throw new Error('Expected livingtree loot to fall on opposite sides along the camera right vector');
  }
  const [crumble, axe] = ops(burnt, 'SoundEmitter', 'PlaySound').map(op => op.args[0]);
  const [beaver, hit, fall, die] = ops(fallRight, 'SoundEmitter', 'PlaySound').map(op => op.args[0]);
  const [burntWork] = ops(burnt, 'components.workable', 'SetWorkLeft').at(-1).args;
  const [radiusDST, height] = args(client, 'Physics', 'SetCapsule');
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    ...snapshotClips(snapshot, animation, bank, 1),
    clipSeconds: clipSeconds(readClips(animation, bank), 'livingtree'),
    tags: tags.filter(tag => tag !== snowTag),
    snow: {
      tag: snowTag,
      symbol: snowSymbol,
      build: snowBuild,
      source: snowSource,
      layer: snowLayer,
      buildup: buildup(fallLeft),
      snowyBuildup: buildup(snow),
    },
    lunarHail: {
      work: args(master, 'components.lunarhailbuildup', 'SetTotalWorkAmount')[0],
      moonGlass: args(master, 'components.lunarhailbuildup', 'SetMoonGlassAmount')[0],
      decayPeriod: master.tuning.LUNARHAIL_BUILDUP_DECAY_TICK_TIME,
      decayRate: master.tuning.LUNARHAIL_BUILDUP_DECAY_RATE,
    },
    physics: { radius: radiusDST, height, deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0] },
    tree: {
      icon: icon(client),
      work: work(master, 'CHOP'),
      burnable: burnable(master, 0),
      finalFireLevel: ops(master, 'components.burnable', 'SetFXLevel').at(-1).args[0],
      propagator: propagator(snapshot.recordings.slice(1), 'medium'),
      hauntCooldown: cooldown(master),
    },
    stump: {
      tag: ops(stump, 'inst', 'AddTag').at(-1).args[0],
      icon: icon(stump),
      work: work(stump, 'DIG', 1),
      burnable: burnable(stump, 1),
      // makestump replaces the tree's MakeMediumPropagator with MakeSmallPropagator: the second write.
      propagator: propagator([stump, fallRight, fallLeft], 'small', 1),
      hauntCooldown: cooldown(stump),
      loot: args(stump, 'components.lootdropper', 'SpawnLootPrefab')[0],
    },
    burnt: {
      tag: ops(burnt, 'inst', 'AddTag').at(-1).args[0],
      icon: icon(burnt),
      work: burntWork,
      loot: args(burnt, 'components.lootdropper', 'SpawnLootPrefab')[0],
      rayTestOnBB: args(burnt, 'AnimState', 'SetRayTestOnBB')[0],
      extinguishDelay: delay(burnt, 'Extinguish'),
      hauntCooldown: cooldown(burnt),
    },
    sounds: { crumble, axe, beaver, hit, fall, die },
    loot: { normal: normalLoot, chance: { prefab: chancePrefab, chance }, fallOffset: fx.x },
    shake: { delay: delay(fallRight, 'ShakeCamera'), duration, speed, scale, radius },
    halloween: { event: halloween.scenario.specialEvent, delay: delay(halloween, 'OnHalloweenSetup') },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance, [['DoTaskInTime', { parameters: [instance], returnType: 'void' }]]),
    localContracts: { makestump: { parameters: [instance, 'boolean | undefined'], returnType: 'void' } },
    registrations: [
      {
        target: 'components.workable',
        name: 'SetOnWorkCallback',
        kind: 'call',
        parameters: [instance, 'Worker', 'number'],
        returnType: 'void',
      },
      {
        target: 'components.workable',
        name: 'SetOnFinishCallback',
        kind: 'call',
        parameters: [instance, 'Worker'],
        returnType: 'void',
      },
      { target: 'components.burnable', name: 'SetOnBurntFn', kind: 'call', parameters: [instance], returnType: 'void' },
      ...persistRegistrations(instance),
    ],
  });
}

export default { prefab: 'livingtree', profile, config, signatures };
