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
  written,
} from './config-helpers.mjs';
import { floatingEffects, launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

// prefabs/bedroll.lua's bedroll_straw: common_fn("swap_bedroll_straw", "swap_bedroll_straw") plus the straw roll's
// sleepingbag ticks, stackable and onuse. bedroll_furry's finiteuses, temperature tick and skinned onuse are not
// reachable from this prefab; neither prefab sets a stategraph or a brain.
const profile = {
  file: 'prefabs/bedroll.lua',
  scenes: standardScenes('bedroll_straw', {
    chains: ['fire', 'sinking'],
    prefabFiles: ['prefabs/bedroll.lua', 'prefabs/ash.lua'],
    animations: { swap_bedroll_straw: ['swap_bedroll_straw.zip'], ashes: ['ash.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      tuning: [
        'LARGE_FUEL',
        'SLEEP_HEALTH_PER_TICK',
        'SLEEP_SANITY_PER_TICK',
        'STACK_SIZE_LARGEITEM',
        'LAUNCH_SPEED_SMALL',
        'HAUNT_CHANCE_ALWAYS',
        'HAUNT_TINY',
      ],
      // The sleeper lies down on the roll (onuse overrides its swap_bedroll symbol), then wakes: with no finiteuses,
      // onwake takes one roll off the stack and removes it.
      steps: [{ call: ['onuse', 'sleeper'] }, { field: ['sleepingbag', 'onwake', 'self', 'sleeper'] }],
    },
    // MakeSmallPropagator's second random draw.
    { name: 'master-seed', master: true, seed: 43 },
    // MakeInventoryFloatable on water: the bank swap and the floating effects.
    { name: 'master-ocean', master: true, seed: 44, floating: true },
  ],
  typeImports: [
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['ItemUseSleeper', '@dontstarve-web/inventory'],
    ['SleepingBagInst', '../../../componets/src/sleepingbag'],
    ['SleepingBagSleeper', '../../../componets/src/sleepingbag'],
  ],
};

function config(snapshot) {
  const [client, master, seed, ocean] = snapshot.recordings;
  // common_fn: the ground art, and MakeInventoryFloatable with swap_data only (no swap_bank, so no bank swap).
  const presentation = recording => {
    const [clip, loop] = args(recording, 'AnimState', 'PlayAnimation');
    const [swap] = args(recording, 'components.floater', 'SetSwapData');
    return {
      bank: args(recording, 'AnimState', 'SetBank')[0],
      build: args(recording, 'AnimState', 'SetBuild')[0],
      facings: facings(recording),
      clip,
      loop: loop ?? false,
      tags: firstArgs(ops(recording, 'inst', 'AddTag')),
      floater: {
        size: args(recording, 'components.floater', 'SetSize')[0],
        verticalOffset: args(recording, 'components.floater', 'SetVerticalOffset')[0],
        scale: args(recording, 'components.floater', 'SetScale')[0],
        swapData: { bank: swap.bank, anim: swap.anim },
      },
    };
  };
  const art = presentation(client);
  if (JSON.stringify(art) !== JSON.stringify(presentation(master))) {
    throw new Error('The client and MasterSim bedroll_straw presentations differ');
  }
  if (
    ops(client, 'components.floater', 'SetBankSwapOnFloat').length ||
    ops(ocean, 'AnimState', 'SetBankAndPlayAnimation').length
  ) {
    throw new Error('bedroll_straw keeps its bank when floating');
  }
  const [archive] = animAssets(client).map(archiveName);
  if (archive !== `${art.build}.zip` || art.bank !== art.build) {
    throw new Error('Unexpected bedroll_straw ground art');
  }
  const clips = snapshotClips(snapshot, `anim/${archive}`, art.bank, art.facings);
  if (!Object.hasOwn(clips.clips, art.clip)) {
    throw new Error('The bedroll_straw idle clip is not in its bank');
  }
  // onuse: the sleeper's AnimState is the only entity besides the roll the steps touched.
  const sleeper = ops(master, 'AnimState', 'OverrideSymbol', { entity: null }).filter(
    op => op.entity !== master.entity,
  );
  if (sleeper.length !== 1) {
    throw new Error('Expected onuse to override one sleeper symbol');
  }
  const [symbol, build, sourceSymbol] = sleeper[0].args;
  const removed = ops(master, 'inst', 'Remove');
  const stackGet = ops(master, 'components.stackable', 'Get');
  if (removed.length !== 1 || stackGet.length !== 1) {
    throw new Error('Expected onwake to take one roll off the stack and remove it');
  }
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
    ...clips,
    // On water the floater keeps the ground bank (no SetBankAndPlayAnimation), sets the float params and parents the
    // front and back ripple effects.
    floater: {
      ...art.floater,
      floatParams: args(ocean, 'AnimState', 'SetFloatParams'),
      effects: floatingEffects(ocean),
    },
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      friction: args(client, 'Physics', 'SetFriction')[0],
      damping: args(client, 'Physics', 'SetDamping')[0],
      restitution: args(client, 'Physics', 'SetRestitution')[0],
      radius: args(client, 'Physics', 'SetSphere')[0],
    },
    scrapbookSpecialInfo: written(client, 'inst', 'scrapbook_specialinfo'),
    fuel: written(master, 'components.fuel', 'fuelvalue'),
    burnable: {
      prefab: fire,
      offset,
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
    },
    propagator: {
      preset: propagator([master, seed], 'small'),
      damageRange: written(master, 'components.propagator', 'damagerange'),
      damages: written(master, 'components.propagator', 'damages'),
    },
    sleepingbag: {
      healthTick: written(master, 'components.sleepingbag', 'health_tick'),
      sanityTick: written(master, 'components.sleepingbag', 'sanity_tick'),
    },
    stackSize: written(master, 'components.stackable', 'maxsize'),
    sleeperSymbol: { symbol, build, sourceSymbol },
    haunt: launchHaunt(master),
    tuning: master.tuning,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: prefabContract('ItemEntity'),
    typeImports: profile.typeImports,
    localContracts: {
      common_fn: { parameters: ['string', 'string'], returnType: 'ItemEntity' },
      bedroll_straw: { parameters: [], returnType: 'ItemEntity' },
      // sleepingbag.onwake: the component passes its owner and the sleeper's sleepingbaguser.
      onwake: { parameters: ['SleepingBagInst', 'SleepingBagSleeper', 'boolean'], returnType: 'void' },
      // inst.onuse: SGwilson's SLEEPIN ActionHandler passes the bedroll and the player.
      onuse_straw: { parameters: ['ItemEntity', 'ItemUseSleeper'], returnType: 'void' },
    },
  });
}

export default { prefab: 'bedroll_straw', profile, config, signatures };
