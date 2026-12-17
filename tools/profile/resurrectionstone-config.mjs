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

const instance = 'ResurrectionStoneInstance';

const master = (name, options = {}) => ({
  name,
  master: true,
  seed: 42,
  tuning: ['HAUNT_INSTANT_REZ'],
  componentMethods: { cooldown: ['StartCharging'] },
  ...options,
});

/**
 * prefabs/resurrectionstone.lua fn: the touch stone, its cooldown, loot, hauntable and client light FX.
 * No SG or brain. The scenarios run OnInit, the animover hauntable re-add, the activation event and the two
 * cooldown callbacks; the skinned one records the skin initializers. The ghost-vision light FX needs a player.
 */
const profile = {
  file: 'prefabs/resurrectionstone.lua',
  requires: ['util', 'componentutil'],
  // componentutil.lua reads the axis-alignment option labels at load.
  stubs: { strings: 'STRINGS = { UI = { OPTIONS = setmetatable({}, { __index = function() return "" end }) } }' },
  scenarios: [
    { name: 'client', master: false, seed: 42, steps: [{ task: true }] },
    master('master', {
      steps: [
        { task: true },
        { event: ['animover'] },
        { call: ['RemoveComponent', 'hauntable'] },
        { event: ['animover'] },
        { field: ['cooldown', 'startchargingfn', 'self'] },
        { field: ['cooldown', 'onchargedfn', 'self'] },
        { save: {} },
      ],
    }),
    master('master-skinned', { skins: true, skinNames: true }),
  ],
  typeImports: [[instance, '../resurrectionstone']],
};

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));
  const client = recordings.client;
  const masterRecording = recordings.master;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const [animation] = archives;
  if (archives.length !== 2 || animation !== `anim/${bank}.zip` || loop !== false || facings(client) !== 1) {
    throw new Error('Unsupported resurrectionstone art layout');
  }
  const [minimapIcon] = args(client, 'MiniMapEntity', 'SetIcon');
  const [sortOrder] = args(client, 'AnimState', 'SetSortOrder');
  const [loot] = args(masterRecording, 'components.lootdropper', 'SetLoot');
  const [hauntValue] = ops(masterRecording, 'components.hauntable', 'SetHauntValue').map(op => op.args[0]);
  const [cooldownDuration] = args(masterRecording, 'components.cooldown', 'cooldown_duration', { kind: 'write' });
  const [charged] = args(masterRecording, 'components.cooldown', 'charged', { kind: 'write' });
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    loop,
    facings: 1,
    ...snapshotClips(snapshot, animation, bank, 1),
    tags: tags(client, snapshot.file),
    minimapIcon,
    scrapbookAnim: written(client, 'inst', 'scrapbook_anim'),
    sortOrder,
    loot,
    hauntValue,
    cooldown: { duration: cooldownDuration, charged },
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

export default { prefab: 'resurrectionstone', profile, config, signatures };
