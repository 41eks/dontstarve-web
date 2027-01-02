import { isDeepStrictEqual } from 'node:util';

import {
  animAssets,
  archiveName,
  args,
  facings,
  ops,
  propagator,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { assertChecks } from './hound-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import spotlight from './winona-spotlight-config.mjs';
import { winonaSpotlightItemScenes } from './winona-spotlight-scenes.mjs';

const [, , , master] = spotlight.profile.scenarios;
const { spawnStubs, queries, componentMethods } = master;
const deploy = { field: ['deployable', 'ondeploy', 'self', 'point:3,0,7', 'doer', 0] };

/** winona_spotlight.lua's itemfn: the folded spotlight. What it deploys has its own profile. */
const profile = {
  file: 'prefabs/winona_spotlight.lua',
  requires: ['class', 'util', 'prefabutil'],
  scenes: winonaSpotlightItemScenes,
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      skinInventoryNames: true,
      constants: ['DEPLOYSPACING', 'DEPLOYSPACING_RADIUS'],
    },
    { name: 'master-seed-43', master: true, seed: 43 },
    {
      name: 'master-deploy',
      master: true,
      seed: 42,
      taskHandles: true,
      spawnStubs,
      queries,
      componentMethods,
      steps: [deploy],
    },
  ],
  typeImports: [
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['PrefabInstance', '../prefabInstance'],
    ['Vector3', 'three'],
  ],
};

function config(snapshot) {
  const [client, built, other, deployed] = snapshot.recordings;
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
  const { constants } = built;
  const [spacing] = args(built, 'components.deployable', 'SetDeploySpacing');
  const [archive] = animAssets(client).map(archiveName);
  const itemClips = new Set(['OnDeploy', 'itemfn', 'ChangeToItem']);
  const clips = snapshotClips(
    { ...snapshot, clipPlays: snapshot.clipPlays.filter(({ within }) => itemClips.has(within)) },
    `anim/${archive}`,
    bank,
    facings(client),
  );
  const spawned = deployed.operations.filter(op => op.target === 'global' && op.name === 'SpawnPrefab');
  assertChecks('winona_spotlight_item', {
    'the client and MasterSim declare the same look': [isDeepStrictEqual(look(client), look(built))],
    'the default placer spacing': [spacing === constants.DEPLOYSPACING.PLACER_DEFAULT],
    'it floats without another bank': [
      isDeepStrictEqual(args(client, 'components.floater', 'SetSwapData'), [{ bank, anim: clip }]),
    ],
    'deploying spawns the spotlight and removes the item': [
      spawned.some(op => op.args[0] === 'winona_spotlight'),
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
    nameOverride: args(client, 'inst', 'SetPrefabNameOverride')[0],
    floater: { size, verticalOffset, scale },
    skins: Object.fromEntries(
      built.skins.map(({ name, operations }) => [
        name,
        `dynamic/${operations.find(op => op.name === 'SetSkin').args[0]}.zip`,
      ]),
    ),
    deployable: {
      prefab: 'winona_spotlight',
      restrictedtag: written(built, 'components.deployable', 'restrictedtag'),
      spacing: 'PLACER_DEFAULT',
    },
    burnable: {
      fxLevel: args(built, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(built, 'components.burnable', 'SetBurnTime')[0],
    },
    propagator: propagator([built, other], 'medium'),
    hauntValue: args(built, 'components.hauntable', 'SetHauntValue')[0],
    ...clips,
  };
}

function signatures(snapshot) {
  const placed = { parameters: ['ItemEntity', 'Vector3', 'PrefabInstance | undefined'], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: new Map(),
    typeImports: profile.typeImports,
    localContracts: { OnDeploy: placed },
  });
}

export default { prefab: 'winona_spotlight_item', profile, config, signatures };
