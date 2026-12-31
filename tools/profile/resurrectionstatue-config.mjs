import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  hammerWorkable,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  workableRegistrations,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'ResurrectionStatueInstance';
const player = { prefab: 'wilson', userid: 'KU_player', attuner: true, health: 150 };

/** components/attunable.lua runs as source: the link, its cost, the saved links and the unlink are the original's. */
const master = (name, seed, options) => ({
  name,
  prefab: 'resurrectionstatue',
  master: true,
  seed,
  queries: { burnable: { IsBurning: false } },
  sourceComponents: ['attunable'],
  spawnStubs: ['attunable_classified', 'collapse_small', 'collapse_big'],
  spawnStubMethods: ['AttachToPlayer'],
  doer: player,
  ...options,
});
const attunable = (method, ...rest) => ({ component: ['attunable', method, ...rest], capture: true });
const link = attunable('LinkToPlayer', 'doer');
const onhit = { work: ['SetOnWorkCallback'] };
const onhammered = { work: ['SetOnFinishCallback'] };
const onburnt = { run: ['burnable', 'SetOnBurntFn', 'self'] };

/**
 * prefabs/resurrectionstatue.lua fn: the meat effigy, its attunement, hammering, burning and save callbacks. No SG or
 * brain. The player's resurrection from it (player_common_extensions.lua, SGwilson's rebirth) is not this prefab's.
 */
const profile = {
  file: 'prefabs/resurrectionstatue.lua',
  requires: ['prefabutil'],
  scenes: standardScenes('resurrectionstatue', {
    chains: ['blast', 'fire', 'sinking'],
    prefabFiles: ['prefabs/resurrectionstatue.lua', 'prefabs/beardhair.lua', 'prefabs/ash.lua'],
    animations: { wilsonstatue: ['wilsonstatue.zip'], beardhair: ['beardhair.zip'], ashes: ['ash.zip'] },
  }),
  scenarios: [
    { name: 'client', prefab: 'resurrectionstatue', master: false, seed: 42 },
    // MakePlacer("resurrectionstatue_placer", "wilsonstatue", "wilsonstatue", "idle").
    { name: 'placer', prefab: 'resurrectionstatue_placer', master: false, seed: 42 },
    master('master', 42, {
      skins: true,
      tuning: ['EFFIGY_HEALTH_PENALTY', 'OLDAGE_HEALTH_SCALE'],
      steps: [
        { save: true },
        link,
        // Already attuned: CanAttune refuses without a reason.
        link,
        attunable('OnSave'),
        // While attune_on plays, onunlink stays silent.
        { component: ['attunable', 'UnlinkFromPlayer', 'doer'] },
        link,
        onhit,
        { component: ['attunable', 'UnlinkFromPlayer', 'doer'] },
        // A load links and unlinks without the cost, sounds or clips.
        attunable('LinkToPlayer', 'doer', true),
        { component: ['attunable', 'UnlinkFromPlayer', 'doer', true] },
        onhammered,
      ],
    }),
    // onbuilt: linked for free, place, attune_on, idle; the sound follows once place has ended.
    master('built', 43, {
      animationLength: 1,
      steps: [{ event: ['onbuilt', { builder: 'doer' }] }, { taskAt: 1 }, attunable('OnSave')],
    }),
    // A builder who cannot attune: place, idle.
    master('built-without-attuner', 44, {
      animationLength: 1,
      doer: { prefab: 'wilson' },
      steps: [{ event: ['onbuilt', { builder: 'doer' }] }],
    }),
    // onattunecost rounds the health up to match the badge: 40 is refused, 40.1 is enough.
    master('attune-health-40', 45, { doer: { ...player, health: 40 }, steps: [link] }),
    master('attune-health-41', 46, { doer: { ...player, health: 40.1 }, steps: [link] }),
    // An old Wanda's displayed cost: ceil(40 * OLDAGE_HEALTH_SCALE) = 16.
    master('attune-oldage-16', 47, { doer: { ...player, health: 16, tags: ['health_as_oldage'] }, steps: [link] }),
    master('attune-oldage-17', 48, { doer: { ...player, health: 17, tags: ['health_as_oldage'] }, steps: [link] }),
    // Hammered or saved while it burns.
    master('burning', 49, { queries: { burnable: { IsBurning: true } }, steps: [{ save: true }, onhammered] }),
    // Burnt: the attunement is lost, the hit is still, and it breaks into charcoal.
    master('burnt', 50, { steps: [link, onburnt, { save: true }, onhit, onhammered] }),
    master('load-burnt', 51, { steps: [{ call: ['OnLoad', { burnt: true }] }] }),
  ],
  typeImports: [
    [instance, '../resurrectionstatue'],
    ['PlayerInstance', '../player_common'],
    ['EntityPersistData', '../saveRecord'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
  ],
};

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(r => [r.scenario.name, r]));
  const { client, placer, master: attuned, built, burning, burnt } = recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const [animation, ...others] = animAssets(client);
  const [placerClip, placerLoop] = args(placer, 'AnimState', 'PlayAnimation');
  const plays = recording => firstArgs(ops(recording, 'AnimState', 'PlayAnimation')).join();
  const pushes = recording => JSON.stringify(ops(recording, 'AnimState', 'PushAnimation').map(op => op.args));
  const sounds = recording =>
    firstArgs(ops(recording, 'SoundEmitter', 'PlaySound'))
      .map(path => path.split('/').at(-1))
      .join();
  const returns = (recording, name) =>
    JSON.stringify(ops(recording, 'components.attunable', name, { kind: 'return' }).map(op => op.args));
  const saves = recording => JSON.stringify(ops(recording, 'inst', 'OnSave', { kind: 'return' }).map(op => op.args[0]));
  const costs = recording => ops(recording, 'components.health', 'DoDelta', { entity: null }).map(op => op.args[0]);
  const spawns = recording =>
    firstArgs(ops(recording, 'global', 'SpawnPrefab', { entity: 0 }))
      .filter(name => name.startsWith('collapse'))
      .join();
  const { EFFIGY_HEALTH_PENALTY: penalty, OLDAGE_HEALTH_SCALE } = attuned.tuning;
  const refused = '[[false,"NOHEALTH"]]';
  const checks = {
    art: [animation === `anim/${build}.zip`, !others.length, facings(client) === 1, loop === undefined],
    placer: [args(placer, 'AnimState', 'SetBank')[0] === bank, placerClip === initialClip, placerLoop === true],
    'link, unlink and load': [
      returns(attuned, 'LinkToPlayer') === '[[true],[false],[true],[true]]',
      returns(attuned, 'OnSave') === '[[{"links":["KU_player"]}]]',
      costs(attuned).join() === `${-penalty},${-penalty}`,
      plays(attuned) === 'idle,attune_on,attune_on,hit,attune_off',
      sounds(attuned) === 'on,on,off',
    ],
    built: [
      plays(built) === 'idle,place',
      pushes(built) === '[["attune_on"],["idle",false]]',
      sounds(built) === 'on',
      costs(built).length === 0,
      pushes(recordings['built-without-attuner']) === '[["idle",false]]',
    ],
    cost: [
      returns(recordings['attune-health-40'], 'LinkToPlayer') === refused,
      returns(recordings['attune-health-41'], 'LinkToPlayer') === '[[true]]',
      returns(recordings['attune-oldage-16'], 'LinkToPlayer') === refused,
      returns(recordings['attune-oldage-17'], 'LinkToPlayer') === '[[true]]',
      costs(recordings['attune-oldage-17']).join() === String(-penalty),
    ],
    'hammer and burn': [
      spawns(attuned) === 'collapse_big' && spawns(burning) === 'collapse_big' && spawns(burnt) === 'collapse_small',
      ops(burning, 'components.burnable', 'Extinguish').length === 1,
      args(burnt, 'components.lootdropper', 'SpawnLootPrefab')[0] === 'charcoal',
      saves(attuned) === '[{}]' && saves(burning) === '[{"burnt":true}]' && saves(burnt) === '[{"burnt":true}]',
      ops(recordings['load-burnt'], 'inst', 'AddTag').some(op => op.args[0] === 'burnt'),
    ],
  };
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported resurrectionstatue configuration: ${failed.join('; ')}`);
  }
  const [level] = args(attuned, 'components.burnable', 'SetFXLevel');
  const [burnTime] = args(attuned, 'components.burnable', 'SetBurnTime');
  const [fxPrefab, offset] = args(attuned, 'components.burnable', 'AddBurnFX');
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    facings: 1,
    initialClip,
    ...snapshotClips(snapshot, animation, bank, 1),
    placer: { prefab: 'resurrectionstatue_placer', clip: placerClip, loop: placerLoop },
    skins: Object.fromEntries(
      attuned.skins.map(({ name, operations: [setSkin, ...rest] }) => {
        if (setSkin?.name !== 'SetSkin' || setSkin.args[1] !== build || rest.length) {
          throw new Error(`Unsupported ${name} init_fn`);
        }
        return [name, `dynamic/${setSkin.args[0]}.zip`];
      }),
    ),
    tags: tags(client, snapshot.file),
    scrapbookSpecialinfo: args(client, 'inst', 'scrapbook_specialinfo', { kind: 'write' })[0],
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    physicsRadius: args(client, 'Physics', 'SetCapsule')[0],
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    workable: hammerWorkable(built, snapshot.prefab),
    burnable: { level, burnTime, fxPrefab, offset: [offset.x, offset.y, offset.z] },
    propagator: propagator([attuned, built], 'large'),
    attunableTag: built.operations.find(op => op.name === 'AddTag' && op.entity !== built.entity).args[0],
    healthPenalty: penalty,
    oldageHealthScale: OLDAGE_HEALTH_SCALE,
    sounds: {
      on: 'dontstarve/common/together/meat_effigy_attune/on',
      off: 'dontstarve/common/together/meat_effigy_attune/off',
    },
  };
}

function signatures(snapshot) {
  const linked = { parameters: [instance, 'PlayerInstance', 'boolean | undefined'], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      onattunecost: {
        parameters: [instance, 'PlayerInstance'],
        returnType: "[success: true] | [success: false, reason: 'NOHEALTH']",
      },
      onlink: linked,
      onunlink: linked,
      PlayAttuneSound: { parameters: [instance], returnType: 'void' },
      onbuilt: { parameters: [instance, '{ readonly builder: PlayerInstance }'], returnType: 'void' },
      fn: { parameters: [], returnType: instance },
    },
    registrations: [
      ...workableRegistrations(instance),
      { target: 'components.burnable', name: 'SetOnBurntFn', kind: 'call', parameters: [instance], returnType: 'void' },
      ...persistRegistrations(instance),
    ],
  });
}

export default {
  prefab: 'resurrectionstatue',
  profile,
  config,
  signatures,
  // The skin import, save converter and building placer read the catalog's row: its art and recorded skins.
  catalog: config => ({
    resurrectionstatue: { archive: config.archive, idleAnimation: config.initialClip, skinArchives: config.skins },
  }),
};
