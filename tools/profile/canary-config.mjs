import { clipCatalog } from './clip-scan.mjs';
import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  ops,
  prefabContract,
  propagator,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'BirdInstance';
const master = (name, seed, options = {}) => ({
  name,
  master: true,
  seed,
  stategraph: true,
  worldComponents: {},
  ...options,
});
const replay = (name, seed, input, options = {}) =>
  master(name, seed, {
    state: { isday: true },
    // GetTime() is GetTick() * FRAMES: from tick 92 one tick later is a whole FRAMES, so 1-frame timelines are due
    // on the next update as they are with exact time (from tick 90 the difference rounds just below FRAMES).
    replay: { world: true, random: 0.5, startTick: 92, entities: [], ...input },
    ...options,
  });
const profile = {
  file: 'prefabs/birds.lua',
  scenes: standardScenes('canary', {
    // With this draw none flies off before the ice reaches it.
    seed: 11,
    chains: ['combat', 'freeze', 'setOnFire', 'sinking'],
    prefabFiles: [
      'prefabs/seeds.lua',
      'prefabs/birds.lua',
      'prefabs/feathers.lua',
      'prefabs/meats.lua',
      'prefabs/ash.lua',
    ],
    animations: {
      seeds: ['seeds.zip'],
      crow: ['crow.zip'],
      feather_canary: ['feather_canary.zip'],
      meat_small: ['meat_small.zip'],
    },
    extraModules: ['components/lootdropper'],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util'],
  replayAnimationSeconds: () => clipSeconds(bankClips('anim/crow.zip', 'crow'), 'canary'),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, {
      tuning: ['BIRD_HEALTH', 'BIRD_PERISH_TIME', 'BIRD_SEE_THREAT_DISTANCE', 'HAUNT_TINY', 'BIRD_LEAVINGS_CHANCE'],
      // OnAttacked sends the other birds around it home.
      findEntities: [{}, {}],
      steps: [{ event: ['attacked', { damage: 10 }] }],
    }),
    // A second seed draws different MakeSmallPropagator values, checked against the preset's ranges.
    master('master-seed', 43),
    // A world with a toadstoolspawner gives the canary its gas level, occupier callback and save.
    master('master-toadstool', 44, {
      worldComponents: { toadstoolspawner: {} },
      steps: [{ call: ['OnLoad', { gaslevel: 3 }] }],
    }),
    // A bird at ground height lands from its initial glide, idles, and the idle timeout's roll of .5 switches it round.
    replay(
      'replay-land',
      45,
      { steps: [{ advance: 50 }, { animationDone: 'animover' }, { advance: 2 }] },
      {
        declarations: true,
      },
    ),
    // A scarytoprey entity within flyawaydistance makes the landed bird take off and leave the world.
    replay('replay-threat', 46, {
      entities: [{ id: 'hunter', position: [3, 0, 0], tags: ['scarytoprey'] }],
      steps: [{ advance: 64 }],
    }),
    // Dropped from a holder it is stunned; hit, it flies off when the hit clip ends.
    replay('replay-drop-hit', 47, {
      requires: ['componentutil'],
      steps: [
        { drop: true },
        { advance: 2 },
        { event: 'attacked', data: { damage: 10 } },
        { advance: 3 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    // The idle timeout's other rolls: .65 pecks (and pecks again, the .3 roll failing), .75 hops until the hop clip
    // ends, then a trap holds it until it flies off; .95 caws, and dying plays death.
    replay('replay-peck', 48, { random: 0.65, steps: [{ advance: 80 }] }),
    replay('replay-hop-trapped', 49, {
      random: 0.75,
      steps: [{ advance: 64 }, { animationDone: 'animover' }, { advance: 2 }, { event: 'trapped' }, { advance: 35 }],
    }),
    replay('replay-caw-death', 50, { random: 0.95, steps: [{ advance: 70 }, { event: 'death' }, { advance: 2 }] }),
  ],
  typeImports: [
    [instance, '../birds'],
    ['EntityEventData', '../../../componets/src/entityEvents'],
  ],
};

function config(snapshot) {
  const recording = name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
  const [client, master, seed, toadstool, threat] = [
    'client',
    'master',
    'master-seed',
    'master-toadstool',
    'replay-threat',
  ].map(recording);
  const root = snapshot.declarations.brains.modules.find(({ file }) => file === 'brains/birdbrain.lua').trees[0].root;
  const period = Number(root.arguments[1].expression);
  const [threatQuery] = ops(threat.replay, 'TheSim', 'FindEntities', { kind: 'query', entity: threat.entity }).map(
    op => op.args[0],
  );
  if (root.call !== 'PriorityNode' || !(period > 0) || !threatQuery?.cant?.length || !threatQuery.oneOf?.length) {
    throw new Error('Missing bird brain priorities or threat query filters');
  }
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  const [animation] = animAssets(client);
  if (
    initialLoop !== undefined ||
    facings(client) !== 2 ||
    archiveName(animation) !== 'crow.zip' ||
    !animAssets(client).includes(`anim/${build}.zip`) ||
    args(master, 'inst', 'SetStateGraph')[0] !== 'SGbird'
  ) {
    throw new Error('Unsupported canary art configuration');
  }
  const [sounds] = ops(master, 'inst', 'sounds', { kind: 'write' }).map(op => op.args[0]);
  const randomLoot = ops(master, 'components.lootdropper', 'AddRandomLoot').map(({ args: [prefab, weight] }) => ({
    prefab,
    weight,
  }));
  const [friends] = ops(master, 'global', 'FindEntities', { entity: 0 }).map(op => op.args);
  const [pickedUp, pickedUpAlive, nobounce] = ['canbepickedup', 'canbepickedupalive', 'nobounce'].map(name =>
    written(master, 'components.inventoryitem', name),
  );
  const [, , burnSymbol] = args(master, 'components.burnable', 'AddBurnFX');
  const [, , shatterSymbol] = args(master, 'components.freezable', 'AddShatterFX');
  const { tuning } = master;
  const bank_clips = bankClips(animation, bank);
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build: `${build}.zip`,
    initialClip,
    initialLoop: initialLoop === true,
    facings: 2,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: bank_clips, facings: 2 }),
    clipSeconds: clipSeconds(new Map([...bank_clips].sort(([a], [b]) => a.localeCompare(b))), 'canary'),
    tags: tags(client),
    physics: { mass: args(client, 'Physics', 'SetMass')[0], radius: args(client, 'Physics', 'SetSphere')[0] },
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    sounds,
    trappedbuild: written(master, 'inst', 'trappedbuild'),
    flyawaydistance: written(master, 'inst', 'flyawaydistance'),
    brain: { period, threat: { cant: threatQuery.cant, oneOf: threatQuery.oneOf } },
    // OnAttacked: FindEntities(x, y, z, 30, BIRD_TAGS), maxnum = 5.
    friends: { radius: friends[3], tags: friends[4], max: 5 },
    randomLoot,
    numrandomloot: written(master, 'components.lootdropper', 'numrandomloot'),
    diet: args(master, 'components.eater', 'SetDiet'),
    inventoryitem: {
      canbepickedup: pickedUp,
      canbepickedupalive: pickedUpAlive,
      nobounce,
      sinks: args(master, 'components.inventoryitem', 'SetSinks')[0],
    },
    cookProduct: written(master, 'components.cookable', 'product'),
    health: args(master, 'components.health', 'SetMaxHealth')[0],
    murdersound: written(master, 'components.health', 'murdersound'),
    perishTime: args(master, 'components.perishable', 'SetPerishTime')[0],
    hitEffectSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
    sleeperWatchLight: written(master, 'components.sleeper', 'watchlight'),
    burnable: {
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
      symbol: burnSymbol,
    },
    freezable: { shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0], symbol: shatterSymbol },
    propagator: propagator([master, seed], 'small'),
    hauntable: {
      panicable: written(master, 'components.hauntable', 'panicable'),
      value: args(master, 'components.hauntable', 'SetHauntValue')[0],
    },
    periodicspawner: {
      density: args(master, 'components.periodicspawner', 'SetDensityInRange'),
      minimumSpacing: args(master, 'components.periodicspawner', 'SetMinimumSpacing')[0],
    },
    // OnCanaryLoad's floor of a saved gas level, when the world has a toadstoolspawner.
    loadedGaslevel: written(toadstool, 'inst', '_gaslevel', { line: 181 }),
    tuning: {
      BIRD_LEAVINGS_CHANCE: tuning.BIRD_LEAVINGS_CHANCE,
      BIRD_PERISH_TIME: tuning.BIRD_PERISH_TIME,
      BIRD_SEE_THREAT_DISTANCE: tuning.BIRD_SEE_THREAT_DISTANCE,
      HAUNT_TINY: tuning.HAUNT_TINY,
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      ShouldSleep: { parameters: [instance], returnType: 'boolean' },
      OnAttacked: { parameters: [instance, "EntityEventData['attacked']"], returnType: 'void' },
      OnTrapped: { parameters: [instance, 'unknown'], returnType: 'void' },
      OnPutInInventory: { parameters: [instance], returnType: 'void' },
      OnDropped: { parameters: [instance], returnType: 'void' },
      fn: { parameters: [], returnType: instance },
    },
    // OnCanarySave / OnCanaryLoad are only registered in a world with a toadstoolspawner, which is not ported.
    registrations: [],
  });
}

export default { prefab: 'canary', profile, config, signatures };
