import { isDeepStrictEqual } from 'node:util';

import { animAssets, archiveName, args, facings, ops, snapshotClips, tags, written } from './config-helpers.mjs';
import { floatingEffects, launchHaunt } from './held-item.mjs';
import { assertChecks } from './hound-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

// prefabutil.lua's MakeDeployableKitItem("ocean_trawler_kit", "ocean_trawler", ...): no stategraph and no brain. What
// it deploys, ocean_trawler, has its own profile (ocean-trawler-config.mjs).
const componentMethods = { deployable: ['SetUseGridPlacer'] };
const instanceMethods = ['SetDeployExtraSpacing'];
const deploy = { field: ['deployable', 'ondeploy', 'self', 'point:3,0,7', 'doer', 0] };

const profile = {
  file: 'prefabs/ocean_trawler.lua',
  scenes: standardScenes('ocean_trawler_kit', {
    chains: ['fire', 'sinking'],
    prefabFiles: ['prefabs/ocean_trawler.lua', 'prefabs/ash.lua'],
    animations: { ocean_trawler: ['ocean_trawler.zip'], ashes: ['ash.zip'] },
  }),
  requires: ['prefabutil'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      skinInventoryNames: true,
      componentMethods,
      tuning: ['LARGE_FUEL', 'LAUNCH_SPEED_SMALL', 'HAUNT_CHANCE_ALWAYS', 'HAUNT_TINY'],
      constants: ['DEPLOYMODE', 'DEPLOYSPACING', 'DEPLOYSPACING_RADIUS'],
    },
    { name: 'master-seed-43', master: true, seed: 43, componentMethods },
    // deployablekititem_ondeploy: the trawler is built at the point and the kit is used up.
    {
      name: 'master-deploy',
      master: true,
      seed: 42,
      componentMethods,
      instanceMethods,
      spawnStubs: ['ocean_trawler'],
      steps: [deploy],
    },
    { name: 'master-floating', master: true, seed: 42, componentMethods, floating: true },
  ],
  typeImports: [
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['Vector3', 'three'],
  ],
};

function config(snapshot) {
  const [client, master, , deployed, floating] = snapshot.recordings;
  const look = recording => ({
    bank: args(recording, 'AnimState', 'SetBank')[0],
    build: args(recording, 'AnimState', 'SetBuild')[0],
    clip: args(recording, 'AnimState', 'PlayAnimation')[0],
    tags: tags(recording),
    floater: ['SetSize', 'SetVerticalOffset', 'SetScale'].map(
      name => ops(recording, 'components.floater', name)[0]?.args[0],
    ),
  });
  const { bank, build, clip, tags: added, floater } = look(client);
  const [size, verticalOffset, scale] = floater;
  const { constants, tuning } = master;
  const [mode] = args(master, 'components.deployable', 'SetDeployMode');
  const [spacing] = args(master, 'components.deployable', 'SetDeploySpacing');
  const fuel = written(master, 'components.fuel', 'fuelvalue');
  const spawned = deployed.operations.filter(op => op.target === 'global' && op.name === 'SpawnPrefab');
  const built = deployed.operations.filter(op => op.target === 'inst' && op.name === 'PushEvent');
  const [archive] = animAssets(client).map(archiveName);
  const clips = snapshotClips({ ...snapshot, clipPlays: snapshot.clipPlays }, `anim/${archive}`, bank, facings(client));
  assertChecks('ocean_trawler_kit', {
    'the client and MasterSim declare the same look': [isDeepStrictEqual(look(client), look(master))],
    'the kit clip is in the trawler bank': [archive === `${bank}.zip`, Object.hasOwn(clips.clips, clip)],
    'WATER at MEDIUM spacing, no grid placer': [
      mode === constants.DEPLOYMODE.WATER,
      spacing === constants.DEPLOYSPACING.MEDIUM,
      args(master, 'components.deployable', 'SetUseGridPlacer').every(value => value?.kind === 'nil' || value === null),
    ],
    'LARGE_FUEL and no stack': [
      fuel === tuning.LARGE_FUEL,
      !ops(master, 'components.stackable', 'maxsize', { kind: null }).length,
    ],
    'deploying builds one trawler and removes the kit': [
      spawned.length === 1,
      built.map(op => op.args[0]).join() === 'onbuilt',
      ops(deployed, 'inst', 'Remove').length === 1,
    ],
  });
  return {
    prefab: snapshot.prefab,
    archive,
    bank,
    build,
    idle: clip,
    loop: false,
    tags: added,
    floater: { size, verticalOffset, scale },
    effects: floatingEffects(floating),
    skins: master.skins.map(({ name }) => name),
    linkedSkins: Object.fromEntries(
      master.skins.map(skin => [name(skin), written(skin, 'inst', 'linked_skinname', { entity: skin.entity })]),
    ),
    deployable: {
      prefab: written(master, 'inst', '_prefab_to_deploy'),
      mode: 'WATER',
      spacing: constants.DEPLOYSPACING_RADIUS[spacing],
      event: built[0].args[0],
    },
    fuel,
    burnable: {
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
    },
    haunt: launchHaunt(master),
    ...clips,
  };
}
const name = skin => skin.name;

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    registrations: [
      {
        target: 'components.deployable',
        name: 'ondeploy',
        kind: 'write',
        parameters: ['ItemEntity', 'Vector3', 'unknown', 'number'],
        returnType: 'void',
      },
    ],
    staticContracts: new Map(),
    typeImports: profile.typeImports,
    localContracts: {},
  });
}

export default { prefab: 'ocean_trawler_kit', profile, config, signatures };
