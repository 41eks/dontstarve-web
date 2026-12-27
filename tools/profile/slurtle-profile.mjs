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
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { byName, entered, player, plays, replayOps } from './spider-profile.mjs';

/** What the profiles of prefabs/slurtle.lua share: the slurtle and the snurtle, both of commonfn on SGslurtle. */
const instance = 'SlurtleInstance';
/** slurtle.lua assets: the slurtle bank and build; slurtle_snaily holds only the shell's build. */
const bankArchive = 'anim/slurtle.zip';
export const slurtleClips = () => bankClips(bankArchive, 'slurtle');

export const componentMethods = {
  combat: ['ShareTarget', 'SetKeepTargetFunction'],
  eater: ['SetDiet', 'SetOnEatFn', 'CanEat'],
  health: ['SetAbsorptionAmount'],
  inventory: ['FindItem', 'IsInsulated', 'DropItem'],
  lootdropper: ['AddIfNotChanceLoot'],
  periodicspawner: ['TrySpawn'],
};

/** The MasterSim recordings and replays of one of the two. */
export function slurtleScenarios(prefab) {
  const master = (name, seed, options = {}) => ({
    name,
    prefab,
    master: true,
    seed,
    stategraph: true,
    componentMethods,
    // thief.lua runs from source: StealItem picks the victim's store, hits it and makes it drop the item.
    sourceComponents: ['thief'],
    spawnComponents: { slurtleslime: ['stackable'] },
    uiStrings: true, // componentutil.lua reads UI labels
    ...options,
  });

  /** A MasterSim replay of SGslurtle and the prefab's brain on open ground, math.random() fixed at .5 unless given. */
  const replay = (name, seed, { declarations, freezable, ...options } = {}) =>
    master(name, seed, {
      ...(declarations ? { declarations } : {}),
      queries: {
        health: { IsDead: false },
        freezable: freezable ?? { IsFrozen: false, IsThawing: false },
        inventory: { IsInsulated: false },
      },
      spawnStubs: ['electrocute_fx'],
      animationFrames: Object.fromEntries([...slurtleClips()].map(([clip, { entries }]) => [clip, entries[0].frames])),
      replay: {
        world: true,
        scheduler: true,
        combat: true,
        random: 0.5,
        startTick: 300,
        requires: ['componentutil', 'physics', 'components/combat_replica'],
        locations: { home: [0, 0, 0] },
        entities: [],
        ...options,
      },
    });

  return { master, replay };
}

export const attacked = damage => ({
  event: 'attacked',
  data: { attacker: 'player', damage },
  dataTargets: ['attacker'],
});
export const done = event => ({ animationDone: event });
/** An attacker out of RUN_AWAY_DIST, who only deals the damage. */
export const attacker = { ...player, position: [20, 0, 0], timeAlive: 100, debuffs: [] };
export const food = { prefab: 'rocks', food: true, noncombat: true, tags: ['edible_ELEMENTAL', '_inventoryitem'] };
/** A loose rock, eight seconds old on valid ground. */
export const rock = { ...food, id: 'rocks', position: [1, 0, 0], timeAlive: 10 };
/** A rock in somebody's slots, which stands where its owner does. */
export const held = { ...food, id: 'held', position: [1, 0, 0], timeAlive: 0 };
export const stealing = { actions: ['PICKUP', 'EAT', 'STEAL'], actionResults: true };

/** A chest whose only item is `held`. */
export const chest = {
  id: 'chest',
  prefab: 'treasurechest',
  position: [1, 0, 0],
  timeAlive: 0,
  noncombat: true,
  debuffs: [],
  tags: ['_container'],
  container: true,
  holds: ['held'],
};
/** The mound it calls home. */
export const mound = {
  id: 'mound',
  prefab: 'slurtlehole',
  position: [1, 0, 0],
  timeAlive: 0,
  noncombat: true,
  burning: false,
  childspawner: {},
};

export const slurtleSource = {
  file: 'prefabs/slurtle.lua',
  requires: ['class', 'componentutil', 'brain', 'behaviourtree', 'util', 'simutil'],
  typeImports: [
    [instance, '../slurtle'],
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['PrefabInstance', '../prefabInstance'],
    ['CombatInst', '../../../componets/src/combat'],
  ],
};

/** The recordings a config reads, and what its checks ask of the replays. */
export function reader(snapshot) {
  const recordings = byName(snapshot);
  const replay = name => recordings[`replay-${name}`];
  return {
    ...recordings,
    replay,
    states: name => entered(replay(name)).join(),
    plays: name => plays(replay(name)),
    absorptions: name =>
      replayOps(replay(name), 'components.health', 'call', 'SetAbsorptionAmount').map(op => op.args[0]),
    calls: (name, target, method) => replayOps(replay(name), target, 'call', method).map(op => op.args),
  };
}

/** Each check names an assumption the port relies on; a failed one fails generation and --check. */
export function assertChecks(prefab, checks) {
  const failed = Object.keys(checks).filter(check => checks[check].includes(false));
  if (failed.length) {
    throw new Error(`Unsupported ${prefab} configuration: ${failed.join('; ')}`);
  }
}

/** The configuration commonfn and both constructors give; `shell` is the snurtle's OverrideSymbol. */
export function slurtleConfig(snapshot, shell = {}) {
  const { client, master } = byName(snapshot);
  const { tuning: values } = master;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const clips = slurtleClips();
  const [, shatterOffset, shatterSymbol] = args(master, 'components.freezable', 'AddShatterFX');
  const [fxPrefab, fxOffset, fxSymbol] = args(master, 'components.burnable', 'AddBurnFX');
  const [basetime, randtime] = args(master, 'components.periodicspawner', 'SetRandomTimes');
  const [range, density] = args(master, 'components.periodicspawner', 'SetDensityInRange');
  return {
    prefab: snapshot.prefab,
    animationArchive: 'slurtle.zip',
    buildArchive: `${build}.zip`,
    bank,
    build,
    ...shell,
    facings: facings(client),
    initialClip: 'idle',
    initialLoop: true,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: clips, facings: facings(client) }),
    clipSeconds: clipSeconds(new Map([...clips].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
    },
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    diet: args(master, 'components.eater', 'SetDiet'),
    health: args(master, 'components.health', 'SetMaxHealth')[0],
    walkspeed: written(master, 'components.locomotor', 'walkspeed'),
    hiteffectsymbol: written(master, 'components.combat', 'hiteffectsymbol'),
    chanceLootTable: args(master, 'components.lootdropper', 'SetChanceLootTable')[0],
    ifNotChanceLoot: args(master, 'components.lootdropper', 'AddIfNotChanceLoot')[0],
    periodicspawner: {
      prefab: args(master, 'components.periodicspawner', 'SetPrefab')[0],
      basetime,
      randtime,
      range,
      density,
      spacing: args(master, 'components.periodicspawner', 'SetMinimumSpacing')[0],
    },
    explosive: {
      range: written(master, 'components.explosive', 'explosiverange'),
      damage: written(master, 'components.explosive', 'explosivedamage'),
      lightonexplode: written(master, 'components.explosive', 'lightonexplode'),
    },
    burnable: {
      level: args(master, 'components.burnable', 'SetFXLevel')[0],
      time: args(master, 'components.burnable', 'SetBurnTime')[0],
      canlight: written(master, 'components.burnable', 'canlight'),
      fxPrefab,
      fxOffset,
      symbol: fxSymbol,
    },
    freezable: {
      shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0],
      resistance: args(master, 'components.freezable', 'SetResistance')[0],
      offset: shatterOffset,
      symbol: shatterSymbol,
    },
    tuning: values,
    brain: Object.values(snapshot.declarations.brainConstants)[0],
  };
}

/** The callbacks of slurtle.lua, typed for the class both prefabs share. */
export function signatures(snapshot) {
  const inst = instance;
  const attack = '{ readonly attacker?: CombatInst } | undefined';
  return emitPrefabSignatures([snapshot], {
    typeImports: slurtleSource.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      KeepTarget: { parameters: [inst, 'PrefabInstance'], returnType: 'boolean' },
      IsSlurtle: { parameters: ['CombatInst'], returnType: 'boolean' },
      Slurtle_OnAttacked: { parameters: [inst, attack], returnType: 'void' },
      Snurtle_OnAttacked: { parameters: [inst, attack], returnType: 'void' },
      OnIgniteFn: { parameters: [inst], returnType: 'void' },
      OnExtinguishFn: { parameters: [inst], returnType: 'void' },
      OnExplodeFn: { parameters: [inst], returnType: 'void' },
      OnEatElement: { parameters: [inst, 'ItemEntity'], returnType: 'void' },
      OnNotChanceLoot: { parameters: [inst], returnType: 'void' },
      OnInit: { parameters: [inst], returnType: 'void' },
      CustomOnHaunt: { parameters: [inst], returnType: 'boolean' },
      snurtle_common_postinit: { parameters: [inst], returnType: 'void' },
    },
  });
}
