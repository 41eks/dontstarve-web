import {
  animAssets,
  archiveName,
  args,
  facings,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'CarrotPlantedInstance';

/**
 * prefabs/carrot.lua fn. It draws nothing itself, but MakeSmallPropagator draws its values, so two MasterSim seeds
 * expose them. The planted art has no random frame or colour.
 */
const profile = {
  file: 'prefabs/carrot.lua',
  scenes: standardScenes('carrot_planted', {
    chains: ['fire'],
    prefabFiles: ['prefabs/carrot.lua', 'prefabs/ash.lua'],
    animations: { carrot: ['carrot.zip'], ashes: ['ash.zip'] },
  }),
  // scrapbook_anim is only written while the scrapbook's data is being made.
  stubs: { 'carrot_planted/scrapbook': 'CREATING_SCRAPBOOK_DATA = true' },
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    { name: 'master', master: true, seed: 42, tuning: ['HAUNT_TINY'] },
    { name: 'master-seed-43', master: true, seed: 43, tuning: ['HAUNT_TINY'] },
  ],
  typeImports: [[instance, '../carrot_planted']],
};

function config(snapshot) {
  const [client, master, otherSeed] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const [animation] = archives;
  if (
    archives.length !== 1 ||
    animation !== `anim/${bank}.zip` ||
    animation !== `anim/${build}.zip` ||
    loop !== undefined ||
    facings(client) !== 1
  ) {
    throw new Error('Unsupported carrot_planted art layout');
  }
  const [product, regrowTime] = args(master, 'components.pickable', 'SetUp');
  const [picksound] = args(master, 'components.pickable', 'picksound', { kind: 'write' });
  const [removeWhenPicked] = args(master, 'components.pickable', 'remove_when_picked', { kind: 'write' });
  const [quickpick] = args(master, 'components.pickable', 'quickpick', { kind: 'write' });
  const [fxLevel] = args(master, 'components.burnable', 'SetFXLevel');
  const [burnTime] = args(master, 'components.burnable', 'SetBurnTime');
  const [burnFx] = args(master, 'components.burnable', 'AddBurnFX');
  const [hauntValue] = args(master, 'components.hauntable', 'SetHauntValue');
  if (hauntValue !== master.tuning.HAUNT_TINY) {
    throw new Error('Unexpected carrot_planted haunt value');
  }
  const [mutatedPrefab] = args(master, 'components.halloweenmoonmutable', 'SetPrefabMutated');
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
    scrapbookAnim: written(master, 'inst', 'scrapbook_anim'),
    pickable: { product, regrowTime, picksound, removeWhenPicked, quickpick },
    burnable: { fxLevel, burnTime, burnFx },
    propagator: propagator([master, otherSeed], 'small'),
    hauntable: { hauntValue },
    halloween: { mutatedPrefab },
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

export default { prefab: 'carrot_planted', profile, config, signatures };
