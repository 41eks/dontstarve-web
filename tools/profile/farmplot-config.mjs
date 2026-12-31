import {
  animAssets,
  archiveName,
  args,
  firstArgs,
  hammerWorkable,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'FarmPlotInstance';
const PLOTS = ['slow_farmplot', 'fast_farmplot'];

/** setfertilityfn at each threshold of its clip choice: empty, med2, med1 and full. */
const FERTILITY_PERCENTS = [0, 0.33, 0.5, 0.66, 1];
const FERTILITY = FERTILITY_PERCENTS.map(percent => ({ field: ['grower', 'setfertility', 'self', percent] }));
/** burnable:Burnt's order: the burnt callback (DefaultBurntStructureFn), burntup (OnBurnt's burnt decor), then onsave. */
const BURNT = [{ run: ['burnable', 'SetOnBurntFn', 'self'] }, { event: ['burntup'] }, { save: true }];

/**
 * prefabs/farmplot.lua plot(2) and plot(3), the slow_farmplot and fast_farmplot it returns; plot(1) is commented out.
 * farm_decor.lua is loaded so RefreshDecor's SpawnPrefab records each decor piece. The client builds the decor before
 * SetPristine; the MasterSim scenarios run setfertilityfn at each threshold, burn the plot (burnt decor and onsave) and
 * hammer it. Two seeds expose MakeMediumPropagator's draws. The placers are not ported: the plot has no recipe.
 */
const profile = {
  file: 'prefabs/farmplot.lua',
  requires: ['prefabutil'],
  prefabFiles: ['prefabs/farm_decor.lua'],
  scenes: standardScenes('slow_farmplot', {
    chains: ['blast', 'fire', 'sinking'],
    prefabFiles: [
      'prefabs/farmplot.lua',
      'prefabs/cutgrass.lua',
      'prefabs/poop.lua',
      'prefabs/log.lua',
      'prefabs/flies.lua',
      'prefabs/ash.lua',
    ],
    animations: {
      farmplot: ['farmplot.zip'],
      cutgrass: ['cutgrass.zip'],
      poop: ['poop.zip'],
      log: ['log.zip'],
      ashes: ['ash.zip'],
      flies: ['flies.zip'],
    },
  }),
  scenarios: [
    { name: 'slow-client', prefab: 'slow_farmplot', master: false, seed: 42 },
    { name: 'slow-master', prefab: 'slow_farmplot', master: true, seed: 42, steps: FERTILITY },
    { name: 'slow-master-seed-43', prefab: 'slow_farmplot', master: true, seed: 43 },
    { name: 'slow-burnt', prefab: 'slow_farmplot', master: true, seed: 42, steps: BURNT },
    { name: 'fast-client', prefab: 'fast_farmplot', master: false, seed: 42 },
    { name: 'fast-master', prefab: 'fast_farmplot', master: true, seed: 42 },
    { name: 'fast-burnt', prefab: 'fast_farmplot', master: true, seed: 42, steps: BURNT },
    {
      name: 'slow-hammered',
      prefab: 'slow_farmplot',
      master: true,
      seed: 42,
      spawnStubs: ['collapse_small'],
      steps: [{ work: ['SetOnFinishCallback', 0] }],
    },
  ],
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    [instance, '../farmplot'],
  ],
};

const recordingNamed = (snapshot, name) => snapshot.recordings.find(recording => recording.scenario.name === name);

/** A decor piece farm_decor.lua's makefn builds: its look, its tags and persists = false. */
function decorLook(recording, entity) {
  const on = { entity };
  const [bank] = args(recording, 'AnimState', 'SetBank', on);
  const [build] = args(recording, 'AnimState', 'SetBuild', on);
  const play = args(recording, 'AnimState', 'PlayAnimation', on);
  if (play.length !== 1 || written(recording, 'inst', 'persists', on) !== false) {
    throw new Error(`Expected a non-looping, non-persisting decor piece on entity ${entity}`);
  }
  return { bank, build, animation: play[0], tags: firstArgs(ops(recording, 'inst', 'AddTag', on)) };
}

/**
 * RefreshDecor's pieces in the order it spawns them: SpawnPrefab(name), entity:SetParent(inst.entity) and the local
 * Transform:SetPosition(offset). `after` skips the spawns of an earlier RefreshDecor.
 */
function decorPieces(recording, looks, after = -1) {
  return recording.operations
    .map((op, index) => ({ op, index }))
    .filter(({ op, index }) => index > after && op.entity === 0 && op.target === 'global' && op.name === 'SpawnPrefab')
    .map(({ op }) => {
      const [prefab, { entity }] = op.args;
      const [parent] = args(recording, 'entity', 'SetParent', { entity });
      if (parent?.entity !== recording.entity) {
        throw new Error(`Expected ${prefab} to be parented to the farm plot`);
      }
      const look = decorLook(recording, entity);
      if (looks[prefab] && JSON.stringify(looks[prefab]) !== JSON.stringify(look)) {
        throw new Error(`Expected every ${prefab} to look the same`);
      }
      looks[prefab] = look;
      return { prefab, position: args(recording, 'Transform', 'SetPosition', { entity }) };
    });
}

function config(snapshot) {
  const client = recordingNamed(snapshot, 'slow-client');
  const master = recordingNamed(snapshot, 'slow-master');
  const archives = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const [orientation] = args(client, 'AnimState', 'SetOrientation');
  const [layer] = args(client, 'AnimState', 'SetLayer');
  const [sortOrder] = args(client, 'AnimState', 'SetSortOrder');
  const animation = `anim/${bank}.zip`;
  if (archives.length !== 1 || archives[0] !== animation || build !== bank || loop !== undefined) {
    throw new Error('Unsupported farmplot art layout');
  }
  // ANIM_ORIENTATION.OnGround is 1 and LAYER_BACKGROUND 4 in constants.lua as the sandbox loads it.
  if (orientation !== 1 || layer !== 4) {
    throw new Error('Expected the farm plot to lie on the ground in LAYER_BACKGROUND');
  }

  // setfertilityfn's clip at each percent: PlayAnimation after the construction's own.
  const fertility = Object.fromEntries(
    ops(master, 'AnimState', 'PlayAnimation')
      .slice(1)
      .map((op, i) => [FERTILITY_PERCENTS[i], op.args[0]]),
  );
  if (Object.keys(fertility).length !== FERTILITY_PERCENTS.length) {
    throw new Error('Expected setfertilityfn to play a clip at each fertility percent');
  }

  const decor = {};
  const plots = Object.fromEntries(
    PLOTS.map(prefab => {
      const short = prefab.split('_')[0];
      const plotClient = recordingNamed(snapshot, `${short}-client`);
      const plotMaster = recordingNamed(snapshot, `${short}-master`);
      const burnt = recordingNamed(snapshot, `${short}-burnt`);
      const constructed = burnt.operations.findIndex(
        op => op.target === 'components.hauntable' && op.name === 'SetOnHauntFn',
      );
      const [saved] = ops(burnt, 'inst', 'OnSave', { kind: 'return' });
      if (saved?.args.at(-1)?.burnt !== true) {
        throw new Error(`Expected ${prefab}'s onsave to write data.burnt once it burnt`);
      }
      return [
        prefab,
        {
          level: written(plotMaster, 'inst', 'level'),
          minimapIcon: args(plotClient, 'MiniMapEntity', 'SetIcon')[0],
          grower: {
            level: written(plotMaster, 'components.grower', 'level'),
            croppoints: written(plotMaster, 'components.grower', 'croppoints'),
            growrate: written(plotMaster, 'components.grower', 'growrate'),
            max_cycles_left: written(plotMaster, 'components.grower', 'max_cycles_left'),
          },
          decor: decorPieces(plotClient, decor),
          burntDecor: decorPieces(burnt, decor, constructed),
        },
      ];
    }),
  );

  const [fxLevel] = args(master, 'components.burnable', 'SetFXLevel');
  const [burnTime] = args(master, 'components.burnable', 'SetBurnTime');
  const burnFx = args(master, 'components.burnable', 'AddBurnFX');
  const burntFns = ops(master, 'components.burnable', 'SetOnBurntFn').map(op => op.args[0].name);
  if (JSON.stringify(burntFns) !== JSON.stringify(['DefaultBurntStructureFn'])) {
    throw new Error('Expected MakeLargeBurnable(inst, nil, nil, true)');
  }
  const hammered = recordingNamed(snapshot, 'slow-hammered');
  // onhammered's SpawnPrefab("collapse_small") and fx:SetMaterial, after the decor RefreshDecor spawned.
  const collapse = ops(hammered, 'global', 'SpawnPrefab', { entity: 0 }).find(op => op.args[0] === 'collapse_small');
  const [material] = collapse ? args(hammered, 'inst', 'SetMaterial', { entity: collapse.args[1].entity }) : [];
  return {
    archive: archiveName(animation),
    buildArchive: archiveName(animation),
    bank,
    build,
    initialClip,
    ...snapshotClips(snapshot, animation, bank, 1),
    sortOrder,
    tags: tags(client, snapshot.file),
    fertility,
    plots,
    decor: Object.fromEntries(
      Object.entries(decor).map(([prefab, look]) => [
        prefab,
        { ...look, archive: `${look.build}.zip`, buildArchive: `${look.build}.zip`, persists: false },
      ]),
    ),
    inspectable: { nameoverride: written(master, 'components.inspectable', 'nameoverride') },
    workable: hammerWorkable(master, 'farmplot'),
    collapse: { prefab: collapse?.args[0], material },
    hauntable: { cooldown: written(master, 'components.hauntable', 'cooldown') },
    burnfx: { prefab: burnFx[0], level: fxLevel, burnTime },
    propagator: propagator([master, recordingNamed(snapshot, 'slow-master-seed-43')], 'medium'),
    events: firstArgs(ops(master, 'inst', 'ListenForEvent')),
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      RefreshDecor: { parameters: [instance, 'boolean'], returnType: 'void' },
      plot: { parameters: ['number'], returnType: `() => ${instance}` },
    },
    registrations: [
      ...workableRegistrations(instance),
      {
        target: 'components.grower',
        name: 'setfertility',
        kind: 'write',
        parameters: [instance, 'number'],
        returnType: 'void',
      },
      {
        target: 'components.inspectable',
        name: 'getstatus',
        kind: 'write',
        parameters: [instance],
        returnType: 'string | undefined',
      },
      {
        target: 'components.hauntable',
        name: 'SetOnHauntFn',
        kind: 'call',
        parameters: [instance],
        returnType: 'boolean',
      },
      ...persistRegistrations(instance),
    ],
  });
}

export default { prefab: 'slow_farmplot', profile, config, signatures };
