import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'PortalInstance';

const master = (name, options = {}) => ({
  name,
  master: true,
  seed: 42,
  componentMethods: { moontrader: ['SetCanAcceptFn', 'SetOnAcceptFn'] },
  ...options,
});

/**
 * prefabs/multiplayer_portal.lua MakePortal("multiplayer_portal_moonrock", ...). The construction portal and the
 * stone portal in the same file are other Prefabs; the scope here excludes the player reroll, so only the moonrock
 * portal's own art, sounds, proximity task and SGmultiplayerportal states are recorded. A cave scene covers the
 * cave branch of moonrock_common_postinit, and the replays drive idle / funnyidle and the spawn states.
 */
const profile = {
  file: 'prefabs/multiplayer_portal.lua',
  stubs: {
    portal: 'GetPortalRez = function() return false end\nWORLDSTATETAGS = { SetTagEnabled = function() end }',
  },
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', { declarations: true }),
    master('master-cave', { cave: true }),
    master('master-proximity', {
      findEntities: [{ position: [1, 0, 0], tags: ['moonportalkey'] }],
      steps: [{ call: ['OnEntityWake'] }],
    }),
    // idle's first animover with a forced low roll enters funnyidle; its animover returns to idle.
    master('replay-idle', {
      replay: {
        startTick: 10,
        random: 0.1,
        steps: [
          { advance: 1 },
          { advance: 31 },
          { animationDone: 'animover' },
          { advance: 31 },
          { animationDone: 'animover' },
          { advance: 31 },
          { animationDone: 'animover' },
          { advance: 31 },
          { animationDone: 'animover' },
        ],
      },
    }),
    // rez_player enters spawn_pre; animover chains spawn_loop and spawn_pst back to idle.
    master('replay-spawn', {
      replay: {
        startTick: 20,
        steps: [
          { advance: 1 },
          { event: 'rez_player' },
          // A second rez request re-enters spawn_pre, whose onexit then kills the activate sound.
          { event: 'rez_player' },
          { advance: 12 },
          { animationDone: 'animover' },
          { advance: 56 },
          { animationDone: 'animover' },
          { advance: 60 },
          { animationDone: 'animover' },
        ],
      },
    }),
  ],
  typeImports: [[instance, '../portal']],
};

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));
  const client = recordings.client;
  const masterRecording = recordings.master;
  const caveRecording = recordings['master-cave'];
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  if (archives.length !== 2 || loop !== true || facings(client) !== 1) {
    throw new Error('Unsupported multiplayer_portal_moonrock art layout');
  }
  const [animation, stone] = archives.map(archiveName);
  const [minimapIcon] = args(client, 'MiniMapEntity', 'SetIcon');
  const [deployRadius] = args(client, 'inst', 'SetDeploySmartRadius');
  const [lightOverride] = args(client, 'AnimState', 'SetLightOverride');
  const hiddenLayers = firstArgs(ops(client, 'AnimState', 'Hide'));
  const symbols = ops(client, 'AnimState', 'OverrideSymbol').map(op => {
    const [symbol, sourceBuild, sourceSymbol] = op.args;
    return { symbol, build: sourceBuild, source: sourceSymbol };
  });
  const [sounds] = args(masterRecording, 'inst', 'sounds', { kind: 'write' });
  const caveSymbols = ops(caveRecording, 'AnimState', 'OverrideSymbol').map(op => {
    const [symbol, sourceBuild, sourceSymbol] = op.args;
    return { symbol, build: sourceBuild, source: sourceSymbol };
  });
  const caveHiddenLayers = firstArgs(ops(caveRecording, 'AnimState', 'Hide'));
  const [fxSpawned] = [ops(masterRecording, 'global', 'SpawnPrefab', { entity: 0 }).map(op => op.args[0])].flat();
  const scrapbookSpecialInfo = written(client, 'inst', 'scrapbook_specialinfo');
  const scrapbookProxy = written(client, 'inst', 'scrapbook_proxy');
  return {
    prefab: snapshot.prefab,
    archive: animation,
    stoneArchive: stone,
    bank,
    build,
    initialClip,
    loop,
    facings: 1,
    ...snapshotClips(snapshot, `anim/${animation}`, bank, 1),
    // moonportal is added only outside a cave, and moontrader after both branches.
    tags: tags(client, snapshot.file).filter(tag => tag !== 'moonportal' && tag !== 'moontrader'),
    moonportalTag: 'moonportal',
    moontraderTag: 'moontrader',
    minimapIcon,
    deployRadius,
    lightOverride,
    hiddenLayers,
    symbols,
    cave: { symbols: caveSymbols, hiddenLayers: caveHiddenLayers },
    fxPrefab: fxSpawned,
    sounds,
    scrapbookSpecialInfo,
    scrapbookProxy,
    stategraph: args(masterRecording, 'inst', 'SetStateGraph')[0],
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'multiplayer_portal_moonrock', profile, config, signatures };
