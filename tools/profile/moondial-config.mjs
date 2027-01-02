import {
  animAssets,
  archiveName,
  args,
  hammerWorkable,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'MoondialInstance';
const phases = ['new', 'quarter', 'half', 'threequarter', 'full'];
const state = moonphase => ({ moonphase, iswaxingmoon: moonphase !== 'half', isalterawake: false });

const profile = {
  file: 'prefabs/moondial.lua',
  scenes: standardScenes('moondial', {
    chains: ['blast', 'sinking'],
    clock: { phase: 'day' },
    prefabFiles: [
      'prefabs/moondial.lua',
      'prefabs/globalmapicon.lua',
      'prefabs/gem.lua',
      'prefabs/mooneye.lua',
      'prefabs/moonrocknugget.lua',
      'prefabs/inv_rocks_ice.lua',
      'prefabs/rock_break_fx.lua',
    ],
    animations: {
      moondial: ['moondial.zip'],
      mooneyes: ['mooneyes.zip'],
      moonrocknugget: ['moonrock_nugget.zip'],
      ice: ['ice.zip'],
    },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42, state: state('new') },
    ...phases.map(phase => ({ name: `master-${phase}`, master: true, seed: 42, state: state(phase) })),
  ],
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    ['LootDropper', '../../../componets/src/lootdropper'],
    ['WorldMoonPhase', '@dontstarve-web/signals'],
    [instance, '../moondial'],
  ],
};

function config(snapshot) {
  const [client, master] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [idleAnimation] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const animation = `anim/${bank}.zip`;
  const buildArchive = `anim/${build}.zip`;
  const waning = snapshot.recordings.find(r => r.scenario.state.moonphase === 'half');
  const reflections = ops(waning, 'AnimState', 'OverrideSymbol');
  if (
    !archives.includes(animation) ||
    !archives.includes(buildArchive) ||
    !reflections.length ||
    reflections.some(op => op.args[0] !== op.args[2] || op.args[1] !== reflections[0].args[1]) ||
    !archives.includes(`anim/${reflections[0].args[1]}.zip`)
  ) {
    throw new Error('Unsupported moondial animation archive or reflection layout');
  }
  const [physicsRadius, physicsHeight] = args(client, 'Physics', 'SetCapsule');
  if (physicsHeight !== 2 || !Number.isFinite(physicsRadius) || physicsRadius <= 0) {
    throw new Error('Expected moondial obstacle physics with a positive radius and default height');
  }
  const [deployRadius] = args(client, 'inst', 'SetDeploySmartRadius');
  if (args(master, 'inst', 'SetStateGraph')[0] !== 'SGmoondial') {
    throw new Error('Expected SGmoondial');
  }
  // fn's plays and SGmoondial's, on the one bank; moondial sets no Transform face mode, so no facing is required.
  const { clips, clipsNotInBank, dynamicClips } = snapshotClips(snapshot, animation, bank, 1);
  return {
    archive: archiveName(animation),
    buildArchive: archiveName(buildArchive),
    bank,
    idleAnimation,
    clips,
    clipsNotInBank,
    dynamicClips,
    tags: tags(client),
    physicsRadius,
    deployRadius,
    workable: hammerWorkable(master, 'moondial'),
    minimap: {
      icon: args(client, 'MiniMapEntity', 'SetIcon')[0],
      cache: args(client, 'MiniMapEntity', 'SetCanUseCache')[0],
      overFog: args(client, 'MiniMapEntity', 'SetDrawOverFogOfWar')[0],
    },
    reflectionBuild: reflections[0].args[1],
    reflectionSymbols: reflections.map(op => op.args[0]),
    light: {
      colour: args(client, 'Light', 'SetColour'),
      falloff: args(client, 'Light', 'SetFalloff')[0],
      intensity: args(client, 'Light', 'SetIntensity')[0],
      phases: Object.fromEntries(
        snapshot.recordings.slice(1).map(recording => {
          const override = args(recording, 'AnimState', 'SetLightOverride')[0];
          const radius = args(recording, 'Light', 'SetRadius')[0];
          const enabled = ops(recording, 'Light', 'Enable').at(-1);
          return [recording.scenario.state.moonphase, { override, radius: enabled.args[0] ? radius : 0 }];
        }),
      ),
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance, [['DoTaskInTime', { parameters: [instance], returnType: 'void' }]]),
    registrations: [
      {
        target: 'components.workable',
        name: 'SetOnFinishCallback',
        kind: 'call',
        parameters: [instance],
        returnType: 'void',
      },
      {
        target: 'components.lootdropper',
        name: 'SetLootSetupFn',
        kind: 'call',
        parameters: ['LootDropper'],
        returnType: 'void',
      },
      {
        target: 'components.inspectable',
        name: 'getstatus',
        kind: 'write',
        parameters: [instance, '{ hasTag?(tag: string): boolean } | undefined'],
        returnType: 'string | undefined',
      },
      ...persistRegistrations(instance),
    ],
  });
}

export default { prefab: 'moondial', profile, config, signatures };
