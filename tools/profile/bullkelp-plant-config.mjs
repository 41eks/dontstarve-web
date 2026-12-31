import {
  animAssets,
  archiveName,
  args,
  bankClips,
  facings,
  ops,
  tags,
  written,
  propagator,
} from './config-helpers.mjs';
import { clipCatalog } from './clip-scan.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'BullkelpPlantInstance';
const childId = 'bullkelp_plant_leaves';
const animationFrames = Object.fromEntries(
  [...bankClips('anim/bullkelp.zip', 'bullkelp')].map(([name, { entries }]) => [name, entries[0].frames]),
);
const master = { master: true, animationFrames };
const empty = { field: ['pickable', 'makeemptyfn', 'self'] };
const profile = {
  file: 'prefabs/bullkelp_plant.lua',
  scenes: standardScenes('bullkelp_plant', {
    // On land it is beached at once.
    ocean: true,
    chains: ['fire'],
    prefabFiles: ['prefabs/bullkelp_plant.lua', 'prefabs/ash.lua', 'prefabs/veggies.lua', 'prefabs/fx.lua'],
    animations: {
      bullkelp: ['bullkelp.zip'],
      bullkelp_underwater: ['bullkelp_underwater.zip'],
      ashes: ['ash.zip'],
      kelp: ['kelp.zip'],
    },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42, constants: ['LAYER_BACKGROUND'] },
    { name: 'leaves-client', prefab: childId, master: false, seed: 42 },
    {
      ...master,
      name: 'master',
      seed: 42,
      tuning: ['BULLKELP_REGROW_TIME'],
      steps: [
        { field: ['pickable', 'onpickedfn', 'self'] },
        { field: ['pickable', 'onregenfn', 'self'] },
        empty,
        { task: true },
      ],
    },
    {
      ...master,
      name: 'master-beached',
      seed: 43,
      ground: 'visual',
      spawnStubs: ['bullkelp_root'],
      steps: [empty, { task: true }],
    },
  ],
  typeImports: [
    [instance, '../bullkelp_plant'],
    ['PrefabInstance', '../prefabInstance'],
  ],
};

function art(recording, plays) {
  const [path] = animAssets(recording);
  const [bank] = args(recording, 'AnimState', 'SetBank');
  const [build] = args(recording, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(recording, 'AnimState', 'PlayAnimation');
  const directions = facings(recording);
  if (animAssets(recording).length !== 1 || path !== `anim/${build}.zip` || loop !== true) {
    throw new Error(`Unsupported ${recording.scenario.name} animation setup`);
  }
  return {
    archive: archiveName(path),
    bank,
    build,
    initialClip,
    loop,
    facings: directions,
    playback: Object.fromEntries(
      ['onpickedfn', 'onregenfn', 'makeemptyfn'].map(callback => [
        callback,
        plays
          .filter(play => play.within === callback)
          .map(({ clip, kind, loop }) => {
            if (!clip || loop === 'dynamic') {
              throw new Error(`Unsupported ${callback} animation`);
            }
            return { clip, kind, loop: loop === true };
          }),
      ]),
    ),
    ...clipCatalog({
      plays,
      bankClips: bankClips(path, bank),
      facings: directions,
    }),
  };
}

function config(snapshot) {
  const [client, leavesClient, first, beached] = snapshot.recordings;
  // Both constructors use inst as the local name. Attribute their plays only to the corresponding bank.
  const childConstructor = snapshot.localFunctions.find(fn => fn.name === 'underwaterleafsfn').startLine;
  const parentPlays = snapshot.clipPlays.filter(play => play.target === 'inst' && play.line < childConstructor);
  const childPlays = snapshot.clipPlays.filter(
    play => play.target === 'inst.underwater' || play.line >= childConstructor,
  );
  if (parentPlays.length + childPlays.length !== snapshot.clipPlays.length) {
    throw new Error('Unclassified bullkelp_plant animation play');
  }
  const plant = art(client, parentPlays);
  const leaves = art(leavesClient, childPlays);
  const [spawned, child] = ops(first, 'global', 'SpawnPrefab', { entity: 0 })[0].args;
  const childContext = { entity: child.entity };
  const [parent] = args(first, 'entity', 'SetParent', childContext);
  const position = args(first, 'Transform', 'SetPosition', childContext);
  const [layer] = args(leavesClient, 'AnimState', 'SetLayer');
  if (
    spawned !== childId ||
    parent.entity !== first.entity ||
    position.some(value => value !== 0) ||
    layer !== client.constants.LAYER_BACKGROUND ||
    written(first, 'inst', 'persists', childContext) !== false
  ) {
    throw new Error('Unexpected bullkelp_plant leaf attachment');
  }

  // fn and makeemptyfn use math.random(numFrames) - 1; fn rolls its shade as .75 + math.random() * .25.
  // The beach checks use 1 + math.random(). Keep the presets rather than the recorded draws.
  const frameCounts = [plant.clips[plant.initialClip].frames, plant.clips.picked.frames];
  const shade = { min: 0.75, span: 0.25 };
  const beachDelay = { min: 1, span: 1 };
  const draws = [first, beached].map(recording => {
    const frames = ops(recording, 'AnimState', 'SetFrame').map(op => op.args[0]);
    const childFrames = ops(recording, 'AnimState', 'SetFrame', childContext).map(op => op.args[0]);
    const [red, green, blue, alpha] = args(recording, 'AnimState', 'SetMultColour');
    const [delay] = args(recording, 'inst', 'DoTaskInTime');
    if (
      frames.length !== frameCounts.length ||
      frames.some(
        (frame, index) =>
          !Number.isInteger(frame) || frame < 0 || frame >= frameCounts[index] || frame !== childFrames[index],
      ) ||
      red !== green ||
      red !== blue ||
      alpha !== 1 ||
      red < shade.min ||
      red >= shade.min + shade.span ||
      delay < beachDelay.min ||
      delay >= beachDelay.min + beachDelay.span
    ) {
      throw new Error(`Unexpected random appearance or delay in ${recording.scenario.name}`);
    }
    return { frames, red, delay };
  });
  if (draws[0].red === draws[1].red || draws[0].delay === draws[1].delay) {
    throw new Error('Expected different bullkelp_plant draws');
  }
  for (const { clip } of parentPlays) {
    if (plant.clips[clip]?.frames !== leaves.clips[clip]?.frames) {
      throw new Error(`Unsynchronized bullkelp_plant clip ${clip}`);
    }
  }

  const [symbol, rippleBuild, source] = args(client, 'AnimState', 'OverrideSymbol');
  const [minimapIcon] = args(client, 'MiniMapEntity', 'SetIcon');
  const [deployRadius] = args(client, 'inst', 'SetDeploySmartRadius');
  const [finalOffset] = args(client, 'AnimState', 'SetFinalOffset');
  const [product, regrowTime] = args(first, 'components.pickable', 'SetUp');
  const sound = written(first, 'components.pickable', 'picksound');
  const [burnTime] = args(first, 'components.burnable', 'SetBurnTime');
  const [fxLevel] = args(first, 'components.burnable', 'SetFXLevel');
  const [firePrefab, burnOffset] = args(first, 'components.burnable', 'AddBurnFX');
  const [rootPrefab] = ops(beached, 'global', 'SpawnPrefab', { entity: 0 }).at(-1).args;
  if (regrowTime !== first.tuning.BULLKELP_REGROW_TIME || finalOffset <= 0) {
    throw new Error('Unexpected bullkelp_plant pickable or offset configuration');
  }
  return {
    prefab: snapshot.prefab,
    ...plant,
    finalOffset,
    tags: tags(client),
    minimapIcon,
    deployRadius,
    ripple: { archive: `${rippleBuild}.zip`, symbol, source },
    shade,
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      friction: args(client, 'Physics', 'SetFriction')[0],
      damping: args(client, 'Physics', 'SetDamping')[0],
      restitution: args(client, 'Physics', 'SetRestitution')[0],
      group: args(client, 'Physics', 'SetCollisionGroup')[0],
      mask: args(client, 'Physics', 'SetCollisionMask'),
      radius: args(client, 'Physics', 'SetSphere')[0],
    },
    // pickable.lua OnSave includes the interaction flag by default.
    pickable: { product, regrowTime, sound, savesCanInteractWith: true },
    burnable: { burnTime, fxLevel, prefab: firePrefab, offset: burnOffset },
    propagator: propagator([first, beached], 'small'),
    hauntCooldown: written(first, 'components.hauntable', 'cooldown'),
    beach: { delay: beachDelay, rootPrefab },
    leaves: {
      prefab: spawned,
      ...leaves,
      tags: tags(leavesClient),
      layer: 'background',
      position,
      persists: written(first, 'inst', 'persists', childContext),
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    registrations: [],
    staticContracts: new Map(),
    localContracts: {
      fn: { parameters: [], returnType: instance },
      underwaterleafsfn: { parameters: [], returnType: 'PrefabInstance' },
      onpickedfn: { parameters: [instance], returnType: 'void' },
      onregenfn: { parameters: [instance], returnType: 'void' },
      makeemptyfn: { parameters: [instance], returnType: 'void' },
      CheckBeached: { parameters: [instance], returnType: 'void' },
      OnCollide: { parameters: [instance, 'unknown'], returnType: 'void' },
    },
  });
}

function catalog(config) {
  return {
    [config.prefab]: {
      archive: config.archive,
      animation: config.initialClip,
      leaves: { prefab: config.leaves.prefab, archive: config.leaves.archive, animation: config.leaves.initialClip },
    },
  };
}

export default { prefab: 'bullkelp_plant', profile, config, signatures, catalog, catalogSection: 'aquaticPlants' };
