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
import battery from './winona-battery-low-config.mjs';
import { winonaBatteryLowItemScenes } from './winona-spotlight-scenes.mjs';

const [, master] = battery.profile.scenarios;
const { spawnStubs, queries, sourceComponents, componentMethods } = master;
/** The fuel it starts with and every callback of it run in fueled.lua itself. */
const fuelled = { sourceComponents };
/** fueled.lua 197-230 with nitre, lying or held: only the first is heard from the item. */
const nitre = held => ({
  name: held ? 'master-fuelled-held' : 'master-fuelled',
  master: true,
  seed: 42,
  ...fuelled,
  queries: { inventoryitem: { IsHeld: held } },
  steps: [
    { component: ['fueled', 'SetPercent', 0.25] },
    {
      fixture:
        'local inst = ... inst.components.fueled:TakeFuelItem({ prefab = "nitre", components = { fuel = { ' +
        'fueltype = "CHEMICAL", fuelvalue = 90, Taken = function() end } }, GetIsWet = function() return false end, ' +
        'Remove = function() end })',
    },
    { save: true },
  ],
});
const deploy = { field: ['deployable', 'ondeploy', 'self', 'point:3,0,7', 'doer', 0] };

/** winona_battery_low.lua's itemfn: the folded generator. What it deploys has its own profile. */
const profile = {
  file: 'prefabs/winona_battery_low.lua',
  requires: battery.profile.requires,
  stubs: battery.profile.stubs,
  scenes: winonaBatteryLowItemScenes,
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      ...fuelled,
      skins: true,
      skinInventoryNames: true,
      constants: ['DEPLOYSPACING', 'DEPLOYSPACING_RADIUS'],
    },
    { name: 'master-seed-43', master: true, seed: 43, ...fuelled },
    {
      name: 'master-deploy',
      master: true,
      seed: 42,
      taskHandles: true,
      spawnStubs,
      queries,
      sourceComponents,
      componentMethods,
      steps: [deploy],
    },
    {
      name: 'master-loaded',
      master: true,
      seed: 42,
      ...fuelled,
      steps: [{ call: ['OnLoad', { nightmare: 40, horror: 10 }] }, { save: true }],
    },
    nitre(false),
    nitre(true),
  ],
  typeImports: [
    ['WinonaBatteryLowItem', '../winona_battery_low'],
    ['EntityPersistData', '../saveRecord'],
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
    // fueled.lua adds the tags of its fuels, and fueldepleted until it is filled, in the MasterSim alone.
    tags: tags(recording).filter(tag => !/_fueled$|^fueldepleted$/.test(tag)),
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
  assertChecks('winona_battery_low_item', {
    'the client and MasterSim declare the same look': [isDeepStrictEqual(look(client), look(built))],
    'the default placer spacing': [spacing === constants.DEPLOYSPACING.PLACER_DEFAULT],
    'it floats as itself': [!ops(client, 'components.floater', 'SetSwapData').length],
    'deploying spawns the generator and removes the item': [
      spawned.some(op => op.args[0] === 'winona_battery_low'),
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
      prefab: 'winona_battery_low',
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
  const contract = (...parameters) => ({ parameters: ['WinonaBatteryLowItem', ...parameters], returnType: 'void' });
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: new Map(),
    typeImports: profile.typeImports,
    localContracts: {
      OnDeploy: contract('Vector3', 'PrefabInstance | undefined'),
      SERVER_PlayFuelSound: contract(),
      CLIENT_PlayFuelSound: contract(),
      Item_OnSave: contract('EntityPersistData'),
      Item_OnLoad: contract('EntityPersistData | undefined'),
    },
  });
}

export default { prefab: 'winona_battery_low_item', profile, config, signatures };
