import {
  animAssets,
  archiveName,
  args,
  bankClips,
  facings,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'ReedsInstance';

/** The grass bank's frame counts, by clip, which GetCurrentAnimationNumFrames answers for SetFrame(math.random(...)). */
const animationFrames = Object.fromEntries(
  [...bankClips('anim/grass.zip', 'grass')].map(([name, { entries }]) => [name, entries[0].frames]),
);

/**
 * prefabs/reeds.lua MakeReeds("reeds", "reeds", "reeds.png"). The fn draws a frame and a mult-colour from math.random,
 * and MakeSmallPropagator draws its own values, so two MasterSim seeds expose them. The tuning rows give the regrow time
 * and the small fuel; the clips are read from the grass bank's anim.bin. The three pickable callbacks are unexecuted.
 */
const profile = {
  file: 'prefabs/reeds.lua',
  scenes: standardScenes('reeds', {
    chains: ['fire'],
    prefabFiles: ['prefabs/reeds.lua', 'prefabs/ash.lua', 'prefabs/cutreeds.lua'],
    animations: { grass: ['grass.zip'], ashes: ['ash.zip'], cutreeds: ['cutreeds.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      tuning: ['REEDS_REGROW_TIME', 'SMALL_FUEL'],
      animationFrames,
    },
    {
      name: 'master-seed-43',
      master: true,
      seed: 43,
      tuning: ['REEDS_REGROW_TIME', 'SMALL_FUEL'],
      animationFrames,
    },
  ],
  typeImports: [[instance, '../reeds']],
};

function config(snapshot) {
  const [client, master, otherSeed] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const [animation] = archives;
  const [buildArchive] = archives.slice(1);
  if (
    archives.length !== 2 ||
    animation !== `anim/${bank}.zip` ||
    buildArchive !== `anim/${build}.zip` ||
    loop !== true ||
    facings(client) !== 1
  ) {
    throw new Error('Unsupported reeds art layout');
  }
  const [icon] = args(client, 'MiniMapEntity', 'SetIcon');
  const clipTable = snapshotClips(snapshot, animation, bank, 1);
  const idleFrames = clipTable.clips.idle.frames;
  if (typeof idleFrames !== 'number' || !Number.isInteger(idleFrames) || idleFrames <= 0) {
    throw new Error('Expected a single integer frame count for the reeds idle clip');
  }
  // SetFrame(math.random(numFrames) - 1) and SetMultColour(0.75 + math.random() * 0.25, ...): check every seed's draw
  // against the presets, then keep the preset.
  for (const recording of [master, otherSeed]) {
    const [frame] = args(recording, 'AnimState', 'SetFrame');
    const [r, g, b, a] = args(recording, 'AnimState', 'SetMultColour');
    if (
      !Number.isInteger(frame) ||
      frame < 0 ||
      frame >= idleFrames ||
      r !== g ||
      g !== b ||
      a !== 1 ||
      r < 0.75 ||
      r >= 1
    ) {
      throw new Error(`Unexpected reeds frame/colour draw in ${recording.scenario.name}`);
    }
  }
  const [product, regrowTime] = args(master, 'components.pickable', 'SetUp');
  const [picksound] = args(master, 'components.pickable', 'picksound', { kind: 'write' });
  const [fuel] = args(master, 'components.fuel', 'fuelvalue', { kind: 'write' });
  const [fxLevel] = args(master, 'components.burnable', 'SetFXLevel');
  const [burnTime] = args(master, 'components.burnable', 'SetBurnTime');
  const [burnFx] = args(master, 'components.burnable', 'AddBurnFX');
  if (
    regrowTime !== master.tuning.REEDS_REGROW_TIME ||
    burnTime !== master.tuning.SMALL_FUEL ||
    fuel !== master.tuning.SMALL_FUEL
  ) {
    throw new Error('Unexpected reeds tuning values');
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    buildArchive: archiveName(buildArchive),
    bank,
    build,
    initialClip,
    loop,
    facings: 1,
    ...clipTable,
    tags: tags(client, snapshot.file),
    minimapIcon: icon,
    frameCount: idleFrames,
    colour: { base: 0.75, spread: 0.25 },
    regrowTime,
    pickable: { product, picksound },
    fuel,
    burnable: { fxLevel, burnTime, burnFx },
    propagator: propagator([master, otherSeed], 'small'),
    hauntable: { cooldown: written(master, 'components.hauntable', 'cooldown') },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      MakeReeds: { parameters: ['string', 'string', 'string'], returnType: instance },
      fn: { parameters: [], returnType: instance },
      onpickedfn: { parameters: [instance], returnType: 'void' },
      onregenfn: { parameters: [instance], returnType: 'void' },
      makeemptyfn: { parameters: [instance], returnType: 'void' },
    },
  });
}

export default { prefab: 'reeds', profile, config, signatures };
