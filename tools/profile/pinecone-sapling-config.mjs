import {
  animAssets,
  archiveName,
  args,
  bankClips,
  facings,
  ops,
  propagator,
  snapshotClips,
  prefabContract,
  tags,
  written,
  workableRegistrations,
} from './config-helpers.mjs';
import { clipCatalog } from './clip-scan.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'PineconeSaplingInstance';
const profile = {
  file: 'prefabs/planted_tree.lua',
  requires: ['util'],
  scenes: standardScenes('pinecone_sapling', {
    chains: ['blast', 'fire'],
    prefabFiles: ['prefabs/planted_tree.lua', 'prefabs/twigs.lua', 'prefabs/ash.lua'],
    animations: { pinecone: ['pinecone.zip'], twigs: ['twigs.zip'], ashes: ['ash.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    { name: 'master', master: true, seed: 42, tuning: ['PINECONE_GROWTIME'], instanceCalls: [['StartGrowing']] },
    {
      name: 'master-seed-43',
      master: true,
      seed: 43,
      tuning: ['PINECONE_GROWTIME'],
      workCallbacks: [{ setter: 'SetOnFinishCallback', x: 0 }],
    },
  ],
  typeImports: [
    [instance, '../pinecone_sapling'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['EntityEventData', '../../../componets/src/entityEvents'],
  ],
};

function config(snapshot) {
  const [client, ...masters] = snapshot.recordings;
  const [master] = masters;
  const [archive] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const play = ops(client, 'AnimState', 'PlayAnimation')[0];
  const [initialClip, loop = false] = play.args;
  const faceMode = facings(client);
  if (animAssets(client).length !== 1 || archive !== `anim/${build}.zip` || bank !== build || faceMode !== 1) {
    throw new Error('Unexpected pinecone sapling art');
  }
  const clips = snapshotClips(
    {
      clipPlays: [
        ...snapshot.clipPlays,
        { clip: initialClip, file: play.source.file, line: play.source.line, within: 'fn' },
      ],
    },
    archive,
    bank,
    faceMode,
  );
  if (!Object.hasOwn(clips.clips, initialClip)) {
    throw new Error(`Missing pinecone sapling clip ${initialClip}`);
  }
  const [timer, timerSeconds] = args(master, 'components.timer', 'StartTimer');
  const growth = master.tuning.PINECONE_GROWTIME;
  if (
    !masters.every(recording => {
      const [name, seconds] = args(recording, 'components.timer', 'StartTimer');
      return name === timer && seconds >= growth.base - growth.random && seconds <= growth.base + growth.random;
    }) ||
    args(masters[1], 'components.timer', 'StartTimer')[1] === timerSeconds
  ) {
    throw new Error('Expected different pinecone sapling growth times within the tuning preset');
  }
  const [radius] = args(client, 'inst', 'SetDeploySmartRadius');
  const [workAction] = args(master, 'components.workable', 'SetWorkAction');
  const [workLeft] = args(master, 'components.workable', 'SetWorkLeft');
  const [event] = ops(master, 'inst', 'ListenForEvent', { line: 151 })[0].args;
  const [onIgnite, onExtinguish] = ops(master, 'inst', 'ListenForEvent')
    .map(op => op.args[0])
    .filter(name => name !== event);
  const growPrefab = written(master, 'inst', 'growprefab');
  if (typeof growPrefab !== 'string' || !client.prefabDependencies.includes(growPrefab)) {
    throw new Error('Expected one evergreen growth prefab declared as a dependency');
  }
  // evergreens.lua handler_growfromseed runs on the replacement tree. Audit its clip in that tree's bank.
  const growClip = 'grow_seed_to_short';
  const swayClips = ['sway1_loop_short', 'sway2_loop_short'];
  const treeClips = clipCatalog({
    plays: [
      { clip: growClip, file: 'prefabs/evergreens.lua', line: 573, within: 'handler_growfromseed' },
      ...swayClips.map(clip => ({ clip, file: 'prefabs/evergreens.lua', line: 239, within: 'PushSway' })),
    ],
    bankClips: bankClips('anim/evergreen_short_normal.zip', growPrefab),
    facings: 1,
  });
  if (Object.keys(treeClips.clipsNotInBank).length) {
    throw new Error(`Missing ${growPrefab} clips for growing from seed`);
  }
  const [waxFn] = args(master, 'components.waxable', 'SetWaxfn');
  const [needsSpray = true] = args(master, 'components.waxable', 'SetNeedsSpray');
  if (waxFn?.kind !== 'callback' || needsSpray !== true) {
    throw new Error('Expected MakeWaxablePlant to register WaxPlant and require spray');
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(archive),
    bank,
    build,
    initialClip,
    loop,
    facings: faceMode,
    ...clips,
    tags: tags(client),
    deployRadius: radius,
    growPrefab,
    grownTreeClip: treeClips.clips[growClip],
    grownTreeSways: swayClips.map(clip => treeClips.clips[clip]),
    growth: { timer, event, ...growth },
    loot: args(master, 'components.lootdropper', 'SetLoot')[0],
    workable: { action: workAction.name.slice('ACTIONS.'.length), workLeft },
    burnable: {
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
      propagator: propagator(masters, 'small'),
      onIgnite,
      onExtinguish,
    },
    haunt: { cooldown: written(master, 'components.hauntable', 'cooldown') },
    waxable: { hasWaxFn: true, needsSpray },
  };
}

function signatures(snapshot) {
  const callback = parameters => ({ parameters, returnType: 'void' });
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      fn: { parameters: [], returnType: instance },
      growtree: callback([instance]),
      startgrowing: callback([instance]),
      stopgrowing: callback([instance]),
      ontimerdone: callback([instance, "EntityEventData['timerdone']"]),
    },
    registrations: workableRegistrations(instance).filter(registration => registration.name === 'SetOnFinishCallback'),
  });
}

export default {
  prefab: 'pinecone_sapling',
  profile,
  config,
  signatures,
  catalogSection: 'plantedSaplings',
  catalog: ({ prefab, archive, initialClip, growth }) => ({ [prefab]: { archive, animation: initialClip, growth } }),
};
