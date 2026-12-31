import { isDeepStrictEqual } from 'node:util';

import { animAssets, archiveName, args, facings, ops, snapshotClips, tags, written } from './config-helpers.mjs';
import { launchHaunt } from './held-item.mjs';
import { assertChecks } from './hound-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

// prefabutil.lua's MakeDeployableKitItem("lunar_forge_kit", "lunar_forge", ...) and MakePlacer("lunar_forge_kit_placer",
// ...): no stategraph and no brain. The lunar_forge the kit deploys is another prefab without a profile yet.
const PLACER = 'lunar_forge_kit_placer';
const componentMethods = { deployable: ['SetUseGridPlacer'] };
const deploy = { field: ['deployable', 'ondeploy', 'self', 'point:3,0,7', 'doer', 0] };

const profile = {
  file: 'prefabs/lunar_forge.lua',
  scenes: standardScenes('lunar_forge_kit', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/lunar_forge.lua'],
    animations: { lunar_forge: ['lunar_forge.zip'] },
  }),
  requires: ['prefabutil'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      componentMethods,
      tuning: ['LAUNCH_SPEED_SMALL', 'HAUNT_CHANCE_ALWAYS', 'HAUNT_TINY'],
      constants: ['DEPLOYMODE', 'DEPLOYSPACING', 'DEPLOYSPACING_RADIUS'],
    },
    { name: 'master-seed-43', master: true, seed: 43, componentMethods },
    // deployablekititem_ondeploy: the forge is built at the point and the kit is used up.
    { name: 'master-deploy', master: true, seed: 42, componentMethods, spawnStubs: ['lunar_forge'], steps: [deploy] },
    { name: 'placer', prefab: PLACER, master: false, seed: 42 },
  ],
};

function config(snapshot) {
  const [client, master, seed43, deployed, placer] = snapshot.recordings;
  const look = recording => ({
    bank: args(recording, 'AnimState', 'SetBank')[0],
    build: args(recording, 'AnimState', 'SetBuild')[0],
    clip: args(recording, 'AnimState', 'PlayAnimation')[0],
    tags: tags(recording),
  });
  const { bank, build, clip, tags: added } = look(client);
  const [placerClip, placerLoop] = args(placer, 'AnimState', 'PlayAnimation');
  const { constants } = master;
  const absent = (component, name, kind = 'call') => !ops(master, `components.${component}`, name, { kind }).length;
  const spawned = deployed.operations.filter(op => op.target === 'global' && op.name === 'SpawnPrefab');
  const built = deployed.operations.filter(op => op.target === 'inst' && op.name === 'PushEvent');
  const archives = animAssets(client).map(archiveName);
  const archive = `${bank}.zip`;
  const clips = snapshotClips(snapshot, `anim/${archive}`, bank, facings(client));
  assertChecks('lunar_forge_kit', {
    'the client, MasterSim and both seeds declare the same look': [
      isDeepStrictEqual(look(client), look(master)),
      isDeepStrictEqual(look(client), look(seed43)),
    ],
    'the kit and placer clips are in the forge bank': [
      archives.includes(archive),
      Object.hasOwn(clips.clips, clip),
      Object.hasOwn(clips.clips, placerClip),
    ],
    'DEFAULT mode and spacing, no grid placer': [
      absent('deployable', 'SetDeployMode'),
      absent('deployable', 'SetDeploySpacing'),
      args(master, 'components.deployable', 'SetUseGridPlacer').every(value => value?.kind === 'nil' || value === null),
    ],
    'it sinks: no floater': [
      args(master, 'components.inventoryitem', 'SetSinks')[0] === true,
      absent('floater', 'SetSize'),
    ],
    'no stack, fuel, fire or skins': [
      absent('stackable', 'maxsize', 'write'),
      absent('fuel', 'fuelvalue', 'write'),
      absent('burnable', 'SetFXLevel'),
      master.skins.length === 0,
    ],
    'deploying builds one forge and removes the kit': [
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
    sinks: true,
    // deployable.lua 38-39: the constructor's mode and spacing, which the kit leaves alone.
    deployable: {
      prefab: written(master, 'inst', '_prefab_to_deploy'),
      mode: 'DEFAULT',
      spacing: constants.DEPLOYSPACING_RADIUS[constants.DEPLOYSPACING.DEFAULT],
      event: built[0].args[0],
    },
    placer: {
      prefab: PLACER,
      bank: args(placer, 'AnimState', 'SetBank')[0],
      build: args(placer, 'AnimState', 'SetBuild')[0],
      clip: placerClip,
      loop: placerLoop,
    },
    haunt: launchHaunt(master),
    ...clips,
  };
}

// ondeploy is prefabutil.lua's deployablekititem_ondeploy, so the schema of lunar_forge.lua has no signature for it.
function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: new Map(),
    typeImports: [],
    localContracts: {},
  });
}

export default { prefab: 'lunar_forge_kit', profile, config, signatures };
