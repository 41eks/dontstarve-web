import { isDeepStrictEqual } from 'node:util';

import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

// prefabs/bundle.lua's `MakeBundle("bundle", 3, nil, { "waxpaper" }, nil, bundle)` (line 678): three sizes, no
// variations (so OnSave / OnPreLoad are nil and no jiggle), waxpaper loot, no toss, and the `bundle` setupdata (line
// 400): `common_postinit` writes SCANNABLE_RECIPENAME and `peekcontainer` is bundle_container. No stategraph or brain.
// The engine's wrapping (`components/bundler.lua` FinishBundling → `unwrappable:WrapItems`) and unwrapping
// (`unwrappable:Unwrap`) are outside the prefab; the scenarios run the callbacks those components call.
export const BUNDLE_FILE = 'prefabs/bundle.lua';
export const BUNDLE_TUNING = ['SMALL_BURNTIME', 'LAUNCH_SPEED_SMALL', 'HAUNT_CHANCE_ALWAYS', 'HAUNT_TINY'];

const profile = {
  file: BUNDLE_FILE,
  scenes: standardScenes('bundle', {
    chains: ['fire', 'sinking'],
    prefabFiles: ['prefabs/bundle.lua', 'prefabs/ash.lua'],
    animations: { bundle: ['bundle.zip'], ashes: ['ash.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      // The engine names the skin before its init_fn runs, so bundle_init_fn's UpdateInventoryImage and
      // AddSkinSounds see it (prefabskin.lua:2166).
      skinNames: true,
      tuning: BUNDLE_TUNING,
      spawnStubs: ['waxpaper', 'bundle_unwrap'],
      queries: { inventoryitem: { GetMoisture: 0, IsWet: false } },
      // unwrappable:WrapItems calls onwrappedfn(inst, #itemdata, doer): 1 item is small, 2-3 medium, 4 large (the
      // bundle_container holds four). Then Unwrap calls onunwrappedfn(inst, pos, doer) with the ground position.
      steps: [
        { run: ['unwrappable', 'SetOnWrappedFn', 'self', 1, 'doer'] },
        { run: ['unwrappable', 'SetOnWrappedFn', 'self', 3, 'doer'] },
        { run: ['unwrappable', 'SetOnWrappedFn', 'self', 4, 'doer'] },
        { run: ['unwrappable', 'SetOnUnwrappedFn', 'self', 'point:1,0,2', 'doer'] },
      ],
    },
    // MakeSmallPropagator's and the flashpoint override's second draw; a two-item wrap gives medium too.
    {
      name: 'master-seed',
      master: true,
      seed: 43,
      steps: [{ run: ['unwrappable', 'SetOnWrappedFn', 'self', 2, 'doer'] }],
    },
    // Burning: ignite blocks unwrapping, extinguish restores it, and burnt marks the bundle and unwraps it at once
    // (`Unwrap(nil, true)`, whose onunwrappedfn then spawns ash instead of the loot). No doer: no sound.
    {
      name: 'master-burn',
      master: true,
      seed: 44,
      spawnStubs: ['ash'],
      steps: [
        { run: ['unwrappable', 'SetOnWrappedFn', 'self', 4] },
        { run: ['burnable', 'SetOnIgniteFn', 'self'] },
        { run: ['burnable', 'SetOnExtinguishFn', 'self'] },
        { run: ['burnable', 'SetOnIgniteFn', 'self'] },
        { run: ['burnable', 'SetOnBurntFn', 'self'] },
        { run: ['unwrappable', 'SetOnUnwrappedFn', 'self', 'point:3,0,4'] },
      ],
    },
  ],
  typeImports: [
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['Vector3', 'three'],
  ],
};

/** The ground presentation the client and MasterSim must declare alike. */
function presentation(recording) {
  const [clip, loop] = args(recording, 'AnimState', 'PlayAnimation', { line: 333 });
  return {
    bank: args(recording, 'AnimState', 'SetBank')[0],
    build: args(recording, 'AnimState', 'SetBuild')[0],
    facings: facings(recording),
    clip,
    loop: loop ?? false,
    tags: tags(recording),
    scrapbookAnim: written(recording, 'inst', 'scrapbook_anim', { line: 334 }),
    scannableRecipeName: written(recording, 'inst', 'SCANNABLE_RECIPENAME'),
    scrapbookSpecialInfo: written(recording, 'inst', 'scrapbook_specialinfo'),
  };
}

/** The physics MakeInventoryPhysics declares. */
export const inventoryPhysics = recording => ({
  mass: args(recording, 'Physics', 'SetMass')[0],
  friction: args(recording, 'Physics', 'SetFriction')[0],
  damping: args(recording, 'Physics', 'SetDamping')[0],
  restitution: args(recording, 'Physics', 'SetRestitution')[0],
  radius: args(recording, 'Physics', 'SetSphere')[0],
});

/** Each skin's archive, and the wrap sound AddSkinSounds writes, from the init_fn operations. */
export function itemSkins(master, check) {
  const skins = {};
  const sounds = {};
  for (const { name, spawned, operations } of master.skins) {
    const skin = operations.find(op => op.target === 'AnimState' && op.name === 'SetSkin');
    if (spawned.length || !skin) {
      throw new Error(`Unexpected ${name} skin declarations`);
    }
    check(name, skin, operations);
    const sound = operations.find(op => op.target === 'inst' && op.name === 'skin_wrap_sound');
    if (typeof sound?.args[0] === 'string') {
      sounds[name] = sound.args[0];
    }
    skins[name] = `dynamic/${skin.args[0]}.zip`;
  }
  return { skins, sounds };
}

/** The flashpoint the prefab writes over Make*Propagator's: `10 + math.random() * 5` (bundle.lua:61 / :380). */
export function flashpointOverride(recordings, file) {
  const draws = recordings.map(recording => {
    const [write] = ops(recording, 'components.propagator', 'flashpoint', { kind: 'write' }).filter(
      op => op.source.file === file,
    );
    const value = write?.args[0];
    if (!(value >= 10 && value <= 15)) {
      throw new Error(`Unexpected flashpoint override in ${recording.scenario.name}`);
    }
    return value;
  });
  if (new Set(draws).size < 2) {
    throw new Error('Expected distinct flashpoint override draws');
  }
  return { low: 10, span: 5 };
}

function config(snapshot) {
  const [client, master, seed, burn] = snapshot.recordings;
  const art = presentation(client);
  if (!isDeepStrictEqual(art, presentation(master))) {
    throw new Error('The client and MasterSim bundle presentations differ');
  }
  const [archive] = animAssets(client).map(archiveName);
  if (archive !== `${art.build}.zip` || art.bank !== art.build) {
    throw new Error('Unexpected bundle art');
  }
  const clips = snapshotClips(snapshot, `anim/${archive}`, art.bank, art.facings);
  if (!Object.hasOwn(clips.clips, art.clip)) {
    throw new Error('The bundle idle clip is not in its bank');
  }

  // OnWrapped: the size suffix of each item count, with the clip and image it selects.
  const sizes = {};
  for (const recording of [master, seed]) {
    const counts = recording.scenario.steps.filter(step => step.run?.[1] === 'SetOnWrappedFn').map(step => step.run[3]);
    const suffixes = firstArgs(ops(recording, 'inst', 'suffix', { kind: 'write' }));
    const plays = firstArgs(ops(recording, 'AnimState', 'PlayAnimation', { line: 254 }));
    const images = firstArgs(ops(recording, 'components.inventoryitem', 'ChangeImageName', { line: 236 }));
    if (suffixes.length !== counts.length || plays.length !== counts.length || images.length !== counts.length) {
      throw new Error(`Expected one size per wrap in ${recording.scenario.name}`);
    }
    counts.forEach((count, index) => {
      const size = { suffix: suffixes[index], clip: plays[index], image: images[index] };
      if (!Object.hasOwn(clips.clips, size.clip)) {
        throw new Error(`The bundle clip ${size.clip} is not in its bank`);
      }
      sizes[count] = size;
    });
  }
  if (sizes[1].suffix !== '_small' || sizes[2].suffix !== '_medium' || sizes[4].suffix !== '_large') {
    throw new Error('Unexpected bundle sizes');
  }
  const wrapSounds = firstArgs(ops(master, 'SoundEmitter', 'PlaySound', { entity: null }));
  if (wrapSounds.length !== 4 || new Set(wrapSounds).size !== 1) {
    throw new Error('Expected the default wrap sound on each wrap and the unwrap');
  }

  // OnUnwrapped: the loot and the unwrap FX at the position, then the bundle is removed.
  const spawned = (recording, line) => firstArgs(ops(recording, 'global', 'SpawnPrefab', { entity: 0, line }));
  const loot = spawned(master, 280);
  const [unwrapFx] = spawned(master, 297);
  const [burntLoot] = spawned(burn, 273);
  if (ops(master, 'inst', 'Remove').length !== 1 || ops(burn, 'inst', 'Remove').length !== 1) {
    throw new Error('Expected the unwrapped bundle to be removed');
  }
  if (spawned(burn, 280).length || spawned(burn, 297).length || spawned(master, 273).length) {
    throw new Error('A burnt bundle spawns only ash');
  }
  const canBeUnwrapped = firstArgs(ops(burn, 'components.unwrappable', 'canbeunwrapped', { kind: 'write' }));
  if (
    !isDeepStrictEqual(canBeUnwrapped, [false, true, false]) ||
    written(burn, 'inst', 'burnt') !== true ||
    !isDeepStrictEqual(args(burn, 'components.unwrappable', 'Unwrap'), [{ kind: 'nil' }, true])
  ) {
    throw new Error('Unexpected bundle burn callbacks');
  }

  const { skins, sounds } = itemSkins(master, (name, skin, operations) => {
    const images = firstArgs(
      operations.filter(op => op.target === 'components.inventoryitem' && op.name === 'ChangeImageName'),
    );
    // basic_init_fn names the image after the skin, then UpdateInventoryImage adds the (unwrapped) _small suffix.
    if (skin.args[1] !== art.build || !isDeepStrictEqual(images, [name, `${name}_small`])) {
      throw new Error(`Unexpected ${name} skin declarations`);
    }
  });
  const [fire, offset] = args(master, 'components.burnable', 'AddBurnFX');
  return {
    prefab: snapshot.prefab,
    archive,
    bank: art.bank,
    build: art.build,
    facings: art.facings,
    idle: art.clip,
    loop: art.loop,
    tags: art.tags,
    scrapbookAnim: art.scrapbookAnim,
    scrapbookSpecialInfo: art.scrapbookSpecialInfo,
    scannableRecipeName: art.scannableRecipeName,
    physics: inventoryPhysics(client),
    inventoryImage: args(master, 'components.inventoryitem', 'ChangeImageName', { line: 364 })[0],
    sinks: args(master, 'components.inventoryitem', 'SetSinks')[0],
    peekContainer: args(master, 'components.unwrappable', 'SetPeekContainer')[0],
    sizes,
    wrapSound: wrapSounds[0],
    loot,
    unwrapFx,
    burntLoot,
    skins,
    skinWrapSounds: sounds,
    burnable: {
      prefab: fire,
      offset,
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
    },
    propagator: {
      preset: propagator([master, seed], 'small'),
      flashpoint: flashpointOverride([master, seed], BUNDLE_FILE),
    },
    haunt: launchHaunt(master),
    tuning: master.tuning,
    ...clips,
  };
}

function signatures(snapshot) {
  const instance = 'ItemEntity';
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      // components/unwrappable.lua:67 and :147: onwrappedfn(inst, #itemdata, doer), onunwrappedfn(inst, pos, doer).
      OnWrapped: { parameters: [instance, 'number', 'unknown'], returnType: 'void' },
      OnUnwrapped: { parameters: [instance, 'Vector3', 'unknown'], returnType: 'void' },
      UpdateInventoryImage: { parameters: [instance], returnType: 'void' },
      onburnt: { parameters: [instance], returnType: 'void' },
      onignite: { parameters: [instance], returnType: 'void' },
      onextinguish: { parameters: [instance], returnType: 'void' },
      // MakeBundle's nested fn, which Prefab registers (line 397).
      fn_L322C5: { parameters: [], returnType: instance },
    },
    registrations: [],
  });
}

export default { prefab: 'bundle', profile, config, signatures };
