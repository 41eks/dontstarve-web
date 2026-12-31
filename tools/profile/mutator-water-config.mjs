import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  prefabContract,
  snapshotClips,
  written,
} from './config-helpers.mjs';
import { floatingEffects, launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

// prefabs/spider_mutators.lua registers mutator_<target> for seven spider kinds, each MakeMutatorFn(target,
// mutator_extra_data[target]). Only "water" has extra data: the spider_water_mutator bank and build instead of the shared
// spider_mutator_all / spider_mutators art. No stategraph and no brain.
const spider = { prefab: 'spider' };
// components/spidermutator.lua runs as is: the recorder has no stand-in for it.
const sourceComponents = ['spidermutator'];
const profile = {
  file: 'prefabs/spider_mutators.lua',
  scenes: standardScenes('mutator_water', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/spider_mutators.lua'],
    animations: { spider_water_mutator: ['spider_water_mutator.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      sourceComponents,
      seed: 42,
      tuning: [
        'HEALING_SMALL',
        'CALORIES_SMALL',
        'SANITY_SMALL',
        'SMALL_FUEL',
        'SMALL_BURNTIME',
        'LAUNCH_SPEED_SMALL',
        'HAUNT_CHANCE_ALWAYS',
        'HAUNT_TINY',
      ],
      // ACTIONS.MUTATE_SPIDER (actions.lua 5622-5628) and the spider's OnEat (spider.lua 366-370): a spider on the ground that
      // is not the target kind mutates; the mutator records the target and the giver on it, pushes "mutate", and takes
      // one mutator off its stack.
      doer: spider,
      steps: [
        { component: ['spidermutator', 'CanMutate', 'doer'], capture: true },
        { component: ['spidermutator', 'Mutate', 'doer', false, 'catcher'] },
      ],
    },
    // A spider_water already: CanMutate refuses it.
    {
      name: 'master-same-target',
      master: true,
      sourceComponents,
      seed: 42,
      doer: { prefab: 'spider_water' },
      steps: [{ component: ['spidermutator', 'CanMutate', 'doer'], capture: true }],
    },
    // SGspider's and SGspider_water's EAT ActionHandler (SGspider.lua 7-9) mutates with skip_event: no "mutate" event.
    {
      name: 'master-skip-event',
      master: true,
      sourceComponents,
      seed: 42,
      doer: spider,
      steps: [{ component: ['spidermutator', 'Mutate', 'doer', true] }],
    },
    // MakeInventoryFloatable on water: no swap data, so the floater keeps the bank and only adds the ripples.
    { name: 'master-ocean', master: true, sourceComponents, seed: 44, floating: true },
  ],
  typeImports: [['ItemEntity', '@dontstarve-web/inventory']],
};

function config(snapshot) {
  const [client, master, same, skip, ocean] = snapshot.recordings;
  const presentation = recording => {
    const [clip, loop] = args(recording, 'AnimState', 'PlayAnimation');
    return {
      bank: args(recording, 'AnimState', 'SetBank')[0],
      build: args(recording, 'AnimState', 'SetBuild')[0],
      facings: facings(recording),
      clip,
      loop: loop ?? false,
      tags: firstArgs(ops(recording, 'inst', 'AddTag')),
      // MakeInventoryFloatable(inst): the default size only, no vertical offset, scale or swap data.
      floater: {
        size: args(recording, 'components.floater', 'SetSize')[0],
        unset: ['SetVerticalOffset', 'SetScale', 'SetSwapData', 'SetBankSwapOnFloat'].filter(
          name => ops(recording, 'components.floater', name).length,
        ),
      },
    };
  };
  const art = presentation(client);
  if (JSON.stringify(art) !== JSON.stringify(presentation(master))) {
    throw new Error('The client and MasterSim mutator_water presentations differ');
  }
  if (art.bank !== 'spider_water_mutator' || art.build !== art.bank || art.clip !== 'water') {
    throw new Error('Expected mutator_extra_data.water art and the "water" clip');
  }
  if (art.floater.unset.length || ops(ocean, 'AnimState', 'SetBankAndPlayAnimation').length) {
    throw new Error('mutator_water keeps its bank when floating');
  }
  const archives = animAssets(client).map(archiveName);
  const archive = `${art.build}.zip`;
  if (!archives.includes(archive)) {
    throw new Error('Expected the spider_water_mutator archive in the prefab assets');
  }
  const clips = snapshotClips(snapshot, `anim/${archive}`, art.bank, art.facings);
  if (!Object.hasOwn(clips.clips, art.clip)) {
    throw new Error('The mutator_water clip is not in its bank');
  }
  // CanMutate: spider.prefab ~= mutation_target.
  const canMutate = recording =>
    recording.operations.find(
      op => op.kind === 'return' && op.target === 'components.spidermutator' && op.name === 'CanMutate',
    )?.args[0];
  if (canMutate(master) !== true || canMutate(same) !== false) {
    throw new Error('Expected CanMutate true for a spider and false for a spider_water');
  }
  // Mutate on a spider not in an inventory: the spider gets mutation_target and mutator_giver, pushes "mutate" unless
  // skip_event, and one mutator comes off the stack.
  const spiderOps = (recording, name) =>
    recording.operations.filter(op => op.entity !== recording.entity && op.target === 'inst' && op.name === name);
  const mutate = recording => ({
    fields: Object.fromEntries(
      spiderOps(recording, 'mutation_target')
        .concat(spiderOps(recording, 'mutator_giver'))
        // The giver is the catcher stand-in (an entity reference) or nil.
        .map(op => [op.name, op.args[0]?.kind ?? op.args[0]]),
    ),
    events: firstArgs(spiderOps(recording, 'PushEvent')),
    stackGet: ops(recording, 'components.stackable', 'Get').length,
    removed: ops(recording, 'inst', 'Remove').length,
  });
  const mutated = mutate(master);
  const skipped = mutate(skip);
  // SetMutationTarget("spider_" .. mutator_target) runs inside the original module, so the target is read from what
  // Mutate writes on the spider.
  const target = mutated.fields.mutation_target;
  if (
    target !== 'spider_water' ||
    mutated.fields.mutator_giver !== 'reference' ||
    skipped.fields.mutator_giver !== 'nil' ||
    JSON.stringify(mutated.events) !== '["mutate"]' ||
    skipped.events.length ||
    skipped.fields.mutation_target !== target ||
    mutated.stackGet !== 1 ||
    mutated.removed !== 1 ||
    skipped.stackGet !== 1
  ) {
    throw new Error(`Unexpected spidermutator:Mutate records ${JSON.stringify({ mutated, skipped })}`);
  }
  // MakeSmallBurnable without MakeSmallPropagator: the mutator burns but does not spread fire.
  if (firstArgs(ops(master, 'inst', 'AddComponent')).includes('propagator')) {
    throw new Error('mutator_water has no propagator');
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
    floater: {
      size: art.floater.size,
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
    scrapbook: {
      anim: written(client, 'inst', 'scrapbook_anim'),
      deps: written(client, 'inst', 'scrapbook_deps'),
    },
    edible: {
      foodType: written(master, 'components.edible', 'foodtype'),
      secondaryFoodType: written(master, 'components.edible', 'secondaryfoodtype'),
      health: written(master, 'components.edible', 'healthvalue'),
      hunger: written(master, 'components.edible', 'hungervalue'),
      sanity: written(master, 'components.edible', 'sanityvalue'),
    },
    mutationTarget: target,
    fuel: written(master, 'components.fuel', 'fuelvalue'),
    burnable: {
      prefab: fire,
      offset,
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
    },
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
      MakeMutatorFn: {
        parameters: ['string', '{ bank: string; build: string } | undefined'],
        returnType: 'ItemEntity',
      },
    },
  });
}

export default { prefab: 'mutator_water', profile, config, signatures };
