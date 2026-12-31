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
import { floatingEffects, launchHaunt } from './held-item.mjs';
import { assertChecks } from './hound-profile.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'WereItemInstance';
const file = 'prefabs/wereitems.lua';
/** Eaters: none, one without the skill's tag, and one with it. */
const eaters = [[], ['tagged:werehuman'], ['tagged:werehuman,cursemaster']];
const getters = ['SetGetHealthFn', 'SetGetSanityFn'];
const componentMethods = { edible: getters, bait: [] };

/**
 * prefabs/wereitems.lua: MakeWereItem("goose"), an item without a stategraph, brain, child entity, skin or save data of
 * its own. MakeWereItem("beaver") and MakeWereItem("moose") share fn; only their clip and their floater (Lua 41) differ.
 */
const profile = {
  file,
  scenes: standardScenes('wereitem_goose', {
    chains: ['fire', 'sinking'],
    prefabFiles: ['prefabs/wereitems.lua', 'prefabs/ash.lua'],
    animations: { wereitems: ['wereitems.zip'], ashes: ['ash.zip'] },
  }),
  // physics.lua's Launch throws the item; only that it was thrown, and how fast, is of interest here.
  stubs: {
    'wereitem_goose/engine':
      'Launch = function(_, launcher, speed) launcher:PushEvent("launched", { speed = speed }) end',
  },
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      skins: true,
      componentMethods,
      tuning: [
        'HEALING_MED',
        'SANITY_MED',
        'CALORIES_MED',
        'STACK_SIZE_LARGEITEM',
        'LAUNCH_SPEED_SMALL',
        'HAUNT_CHANCE_ALWAYS',
        'HAUNT_TINY',
      ],
      // edible.lua GetHealth(eater) and GetSanity(eater) call these with (inst, eater).
      steps: [
        ...getters.flatMap(name => eaters.map(eater => ({ run: ['edible', name, 'self', ...eater] }))),
        // MakeHauntableLaunchAndPerish: a haunt always launches the item, and no cooldown is ever set.
        { run: ['hauntable', 'SetOnHauntFn', 'self', 'entity:playerghost'] },
      ],
    },
    // A second seed for MakeSmallPropagator's draw, on water for the floater's ripples.
    { name: 'master-floating', master: true, seed: 43, floating: true, componentMethods },
  ],
  typeImports: [
    [instance, '../wereitems'],
    ['PrefabInstance', '../prefabInstance'],
  ],
};

function config(snapshot) {
  const [client, master, floating] = snapshot.recordings;
  const [animation, ...otherArchives] = animAssets(client);
  const look = recording => ({
    bank: args(recording, 'AnimState', 'SetBank')[0],
    build: args(recording, 'AnimState', 'SetBuild')[0],
    clip: args(recording, 'AnimState', 'PlayAnimation')[0],
    loop: args(recording, 'AnimState', 'PlayAnimation')[1] ?? false,
    tags: tags(recording, file),
    floater: {
      size: args(recording, 'components.floater', 'SetSize')[0],
      verticalOffset: args(recording, 'components.floater', 'SetVerticalOffset')[0],
      scale: args(recording, 'components.floater', 'SetScale')[0],
    },
  });
  const { bank, build, clip, loop, tags: added, floater } = look(client);
  const { tuning } = master;
  const results = name => ops(master, 'components.edible', name, { kind: 'return' }).map(op => op.args[0]);
  const [health, sanity] = getters.map(results);
  const [fire, offset] = args(master, 'components.burnable', 'AddBurnFX');
  const clips = snapshotClips(snapshot, animation, bank, facings(client));
  assertChecks('wereitem_goose', {
    'one archive and one look on the client and MasterSim': [
      otherArchives.length === 0,
      isDeepStrictEqual(look(client), look(master)),
      Object.hasOwn(clips.clips, clip),
      ops(client, 'components.floater', 'SetBankSwapOnFloat').length === 0,
    ],
    'the penalties come from the two functions, and cursemaster spares its eater': [
      isDeepStrictEqual(health, [-tuning.HEALING_MED, -tuning.HEALING_MED, 0]),
      isDeepStrictEqual(sanity, [-tuning.SANITY_MED, -tuning.SANITY_MED, 0]),
      ops(master, 'components.edible', 'healthvalue', { kind: 'write' }).length === 0,
      ops(master, 'components.edible', 'sanityvalue', { kind: 'write' }).length === 0,
    ],
    'no skins, save data or tradable value': [
      master.skins.length === 0,
      ops(master, 'inst', 'OnSave', { kind: null }).length === 0,
      ops(master, 'components.tradable', 'goldvalue', { kind: 'write' }).length === 0,
    ],
    'a haunt always launches it, without a cooldown': [
      ops(master, 'components.hauntable', 'hauntvalue', { kind: 'write' }).every(
        op => op.args[0] === tuning.HAUNT_TINY,
      ),
      ops(master, 'components.hauntable', 'cooldown', { kind: 'write' }).length === 0,
    ],
    'the tuned hunger and stack': [
      written(master, 'components.edible', 'hungervalue') === tuning.CALORIES_MED,
      written(master, 'components.stackable', 'maxsize') === tuning.STACK_SIZE_LARGEITEM,
    ],
  });
  return {
    prefab: snapshot.prefab,
    wereMode: written(master, 'inst', 'were_mode'),
    archive: archiveName(animation),
    bank,
    build,
    idle: clip,
    loop,
    facings: facings(client),
    ...clips,
    tags: added,
    floater: { ...floater, effects: floatingEffects(floating) },
    edible: {
      foodtype: written(master, 'components.edible', 'foodtype'),
      ismeat: written(master, 'components.edible', 'ismeat'),
      hunger: written(master, 'components.edible', 'hungervalue'),
      /** GetHealthFn and GetSanityFn: what any eater takes, and what a cursemaster does. */
      health: health[0],
      sanity: sanity[0],
      cursemaster: { health: health[2], sanity: sanity[2] },
    },
    stackSize: written(master, 'components.stackable', 'maxsize'),
    burnable: {
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
      fire,
      offset,
    },
    propagator: propagator([master, floating], 'small'),
    haunt: { speed: tuning.LAUNCH_SPEED_SMALL, value: tuning.HAUNT_TINY },
    components: firstArgs(ops(master, 'inst', 'AddComponent').filter(op => op.source.file === file)),
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: getters.map(name => ({
      target: 'components.edible',
      name,
      kind: 'call',
      parameters: [instance, 'PrefabInstance | undefined'],
      returnType: 'number',
    })),
    localContracts: {
      fn: { parameters: [], returnType: instance },
      MakeWereItem: { parameters: ['string'], returnType: 'unknown' },
    },
  });
}

export default { prefab: 'wereitem_goose', profile, config, signatures };
