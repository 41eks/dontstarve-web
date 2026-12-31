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
import { BUNDLE_FILE, BUNDLE_TUNING, flashpointOverride, inventoryPhysics, itemSkins } from './bundle-config.mjs';
import { launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

// prefabs/bundle.lua's `MakeWrap("bundle", "bundle_container", nil, false)` (line 679): the `bundlewrap` item, which
// shares the `bundle` bank and build. Its bundlemaker names `bundle_container` as the bundling container and `bundle`
// as the result. No tag, no stategraph or brain. The doer's `components/bundler.lua` StartBundling calls
// `bundlemaker:OnStartBundling(doer)`, whose callback `OnStartBundling` takes one wrap off the stack and removes it.
const profile = {
  file: BUNDLE_FILE,
  scenes: standardScenes('bundlewrap', {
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
      // The engine names the skin before its init_fn runs (prefabskin.lua:2149's AddSkinSounds reads it).
      skinNames: true,
      tuning: [...BUNDLE_TUNING, 'STACK_SIZE_MEDITEM', 'MED_FUEL', 'TINY_FUEL'],
      steps: [{ run: ['bundlemaker', 'SetOnStartBundlingFn', 'self', 'doer'] }],
    },
    // MakeSmallPropagator's and the flashpoint override's second draw.
    { name: 'master-seed', master: true, seed: 43 },
  ],
  typeImports: [['ItemEntity', '@dontstarve-web/inventory']],
};

function presentation(recording) {
  const [clip, loop] = args(recording, 'AnimState', 'PlayAnimation');
  return {
    bank: args(recording, 'AnimState', 'SetBank')[0],
    build: args(recording, 'AnimState', 'SetBuild')[0],
    facings: facings(recording),
    clip,
    loop: loop ?? false,
    tags: tags(recording),
    pickupSound: written(recording, 'inst', 'pickupsound'),
    scrapbookSpecialInfo: written(recording, 'inst', 'scrapbook_specialinfo'),
  };
}

function config(snapshot) {
  const [client, master, seed] = snapshot.recordings;
  const art = presentation(client);
  if (!isDeepStrictEqual(art, presentation(master))) {
    throw new Error('The client and MasterSim bundlewrap presentations differ');
  }
  const [archive] = animAssets(client).map(archiveName);
  if (archive !== `${art.build}.zip` || art.bank !== art.build) {
    throw new Error('Unexpected bundlewrap art');
  }
  const clips = snapshotClips(snapshot, `anim/${archive}`, art.bank, art.facings);
  if (!Object.hasOwn(clips.clips, art.clip)) {
    throw new Error('The bundlewrap idle clip is not in its bank');
  }
  const [bundlingPrefab, bundledPrefab] = args(master, 'components.bundlemaker', 'SetBundlingPrefabs');
  // OnStartBundling: stackable:Get() of the single wrap, removed.
  if (ops(master, 'components.stackable', 'Get').length !== 1 || ops(master, 'inst', 'Remove').length !== 1) {
    throw new Error('Expected OnStartBundling to take one wrap off the stack and remove it');
  }
  const skinBuilds = {};
  const { skins, sounds } = itemSkins(master, (name, skin, operations) => {
    const images = firstArgs(
      operations.filter(op => op.target === 'components.inventoryitem' && op.name === 'ChangeImageName'),
    );
    const data = operations.find(op => op.target === 'components.bundlemaker' && op.name === 'SetSkinData');
    // bundlewrap_init_fn: basic_init_fn with the bundle build, then the bundled bundle takes the same skin build.
    if (skin.args[1] !== art.build || !isDeepStrictEqual(images, [name]) || data?.args[0] !== skin.args[0]) {
      throw new Error(`Unexpected ${name} skin declarations`);
    }
    skinBuilds[name] = skin.args[0];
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
    pickupSound: art.pickupSound,
    scrapbookSpecialInfo: art.scrapbookSpecialInfo,
    physics: inventoryPhysics(client),
    stackSize: written(master, 'components.stackable', 'maxsize'),
    sinks: args(master, 'components.inventoryitem', 'SetSinks')[0],
    bundlingPrefab,
    bundledPrefab,
    fuel: written(master, 'components.fuel', 'fuelvalue'),
    skins,
    // The build each skin passes to bundlemaker:SetSkinData: the bundled bundle's skin.
    skinBuilds,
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
      // components/bundlemaker.lua:24: onstartbundlingfn(inst, doer); the Lua leaves the doer parameter out.
      OnStartBundling: { parameters: [instance], returnType: 'void' },
      // MakeWrap's nested fn, which Prefab registers (line 67).
      fn: { parameters: [], returnType: instance },
    },
    registrations: [],
  });
}

export default { prefab: 'bundlewrap', profile, config, signatures };
