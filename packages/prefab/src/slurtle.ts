import { ItemEntity } from '@dontstarve-web/inventory';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { SlurtleBrain } from '../../brains/src/slurtlebrain';
import { SlurtleSnailBrain } from '../../brains/src/slurtlesnailbrain';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { Combat, type CombatInst } from '../../componets/src/combat';
import { Eater } from '../../componets/src/eater';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Explosive } from '../../componets/src/explosive';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { HomeSeeker } from '../../componets/src/homeseeker';
import { Inspectable } from '../../componets/src/inspectable';
import { Inventory } from '../../componets/src/inventory';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { PeriodicSpawner } from '../../componets/src/periodicspawner';
import type { Propagator } from '../../componets/src/propagator';
import { Thief } from '../../componets/src/thief';
import { SlurtleStateGraph, type SlurtleGraph } from '../../stategraphs/src/SGslurtle';
import { addComponent } from './components';
import { SLURTLE_CONFIG } from './generated/slurtle.schema';
import type * as Lua from './generated/slurtle.schema';
import { SNURTLE_CONFIG } from './generated/snurtle.schema';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEmitter } from './soundEmitter';
import {
  AddHauntableCustomReaction,
  MakeCharacterPhysics,
  MakeHauntablePanic,
  MakeMediumBurnableCharacter,
  MakeMediumFreezableCharacter,
} from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

/** prefabs/slurtle.lua: the slurtle and the snurtle, makeslurtle and makesnurtle over commonfn. */
export const SLURTLE_ID = SLURTLE_CONFIG.prefab;
export const SNURTLE_ID = SNURTLE_CONFIG.prefab;
export type SlurtleId = typeof SLURTLE_ID | typeof SNURTLE_ID;
type Config = typeof SLURTLE_CONFIG | typeof SNURTLE_CONFIG;

export type SlurtleWorld = Pick<
  PrefabWorldContext,
  'physics' | 'pathfinder' | 'getWatchWorldContent' | 'groundMap' | 'player' | 'restoreItem' | 'fx' | 'fire'
> & {
  isWalkable(position: Vector3): boolean;
  spawnLoot: LootSpawn;
  dropItem: ConstructorParameters<typeof Inventory>[2];
  spawnItem: NonNullable<ConstructorParameters<typeof Inventory>[3]>;
  /** Where each slurtleslime lies, for periodicspawner's density test. */
  getSlimePositions(): Iterable<ReadonlyVector3>;
};

// Lua 17-22
SetSharedLootTable(SLURTLE_CONFIG.chanceLootTable, [
  ['slurtleslime', 1],
  ['slurtleslime', 1],
  ['slurtlehat', 0.1],
]);

// Lua 24-29
SetSharedLootTable(SNURTLE_CONFIG.chanceLootTable, [
  ['slurtleslime', 1],
  ['slurtleslime', 1],
  ['armorsnurtleshell', 0.75],
]);

// Lua 33-36
const MAX_CHASEAWAY_DIST = dstUnitsToWorld(40);
const MAX_TARGET_SHARES = 5;
const SHARE_TARGET_DIST = dstUnitsToWorld(40);
const SPAWN_SLIME_VALUE = 6;

// Both prefabs play the slurtle bank.
const LENGTHS = new Map(Object.entries(SLURTLE_CONFIG.clipSeconds));
const FRAME_RATES = new Map(
  Object.values(SLURTLE_CONFIG.clips).map(
    clip => [clip.name, clip.frames / SLURTLE_CONFIG.clipSeconds[clip.name]] as const,
  ),
);
/** slurtle.lua assets, which both prefabs list: the snurtle's shell is slurtle_snaily's. */
export const SLURTLE_ART = {
  animationArchive: SLURTLE_CONFIG.animationArchive,
  buildArchives: [SLURTLE_CONFIG.buildArchive, SNURTLE_CONFIG.shell.archive, 'frozen.zip'],
  bank: SLURTLE_CONFIG.bank,
};

export class SlurtleInstance extends PrefabInstance {
  get id() {
    return String(this.entityId);
  }
  declare readonly components: PrefabInstance['components'] & {
    burnable: Burnable;
    combat: Combat;
    eater: Eater;
    explosive: Explosive;
    freezable: Freezable;
    hauntable: Hauntable;
    health: Health;
    homeseeker?: HomeSeeker<PrefabInstance>;
    inspectable: Inspectable;
    inventory: Inventory;
    knownlocations: KnownLocations;
    locomotor: LocoMotor;
    lootdropper: LootDropper;
    periodicspawner: PeriodicSpawner;
    propagator: Propagator;
    thief: Thief;
  };
  declare sg: SlurtleGraph;
  declare brain: SlurtleBrain | SlurtleSnailBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  world!: BrainWorld;
  animstate!: AnimPlayback;
  erosion!: ErodeAway;
  spawnItem!: SlurtleWorld['spawnItem'];
  lastmeal = 0;
  stomach = 0;
  // conventions-allow instance-method: simulation clock for BrainInst.
  getTime() {
    return GetTime();
  }
  // conventions-allow instance-method: BrainInst random source.
  random() {
    return Math.random();
  }
  // conventions-allow instance-method: EntityScript death callback used by CommonStates.
  DropDeathLoot() {
    this.components.lootdropper.DropLoot(this.getPosition());
  }
  // conventions-allow instance-method: default EntityScript death level.
  GetDeathLootLevel() {
    return 0;
  }
  // conventions-allow instance-method: Transform.SetFourFaced projects the rotation onto the sprite.
  override setRotation(degrees: number) {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, SLURTLE_CONFIG.facings);
  }
  /**
   * childspawner.lua DoTakeOwnership: knownlocations remembers the home's position, and homeseeker (added if missing)
   * follows the home.
   */
  // conventions-allow instance-method: childspawner:TakeOwnership calls it on the child.
  setHome(home?: PrefabInstance): void {
    if (home === undefined) {
      this.components.homeseeker?.SetHome(undefined);
      return;
    }
    this.components.knownlocations.RememberLocation('home', home.getPosition());
    (this.components.homeseeker ?? addComponent(this, 'homeseeker', HomeSeeker<PrefabInstance>)).SetHome(home);
  }
}

// Lua 43-49
const KeepTarget: Lua.KeepTarget = luaFunction('KeepTarget', (inst: SlurtleInstance, target): boolean => {
  if (!target.isValid()) {
    return false;
  }
  const homePos = inst.components.knownlocations.GetLocation('home');
  return homePos !== undefined && target.GetDistanceSqToPoint(homePos) < MAX_CHASEAWAY_DIST * MAX_CHASEAWAY_DIST;
});

// Lua 51-53
const IsSlurtle: Lua.IsSlurtle = luaFunction('IsSlurtle', (dude: CombatInst): boolean => dude.hasTag('slurtle'));

// Lua 55-59
const Slurtle_OnAttacked: Lua.Slurtle_OnAttacked = luaFunction(
  'Slurtle_OnAttacked',
  (inst: SlurtleInstance, data): void => {
    const attacker = data !== undefined ? data.attacker : undefined;
    inst.components.combat.SetTarget(attacker);
    inst.components.combat.ShareTarget(attacker, SHARE_TARGET_DIST, IsSlurtle, MAX_TARGET_SHARES);
  },
);

// Lua 61-64
const Snurtle_OnAttacked: Lua.Snurtle_OnAttacked = luaFunction(
  'Snurtle_OnAttacked',
  (inst: SlurtleInstance, data): void => {
    const attacker = data !== undefined ? data.attacker : undefined;
    inst.components.combat.ShareTarget(attacker, SHARE_TARGET_DIST, IsSlurtle, MAX_TARGET_SHARES);
  },
);

// Lua 66-69
const OnIgniteFn: Lua.OnIgniteFn = luaFunction('OnIgniteFn', (inst: SlurtleInstance): void => {
  inst.SoundEmitter.PlaySound('dontstarve/creatures/slurtle/rattle', 'rattle');
  inst.persists = false;
});

// Lua 71-74
const OnExtinguishFn: Lua.OnExtinguishFn = luaFunction('OnExtinguishFn', (inst: SlurtleInstance): void => {
  inst.SoundEmitter.KillSound('rattle');
  inst.persists = true;
});

// Lua 76-79
const OnExplodeFn: Lua.OnExplodeFn = luaFunction('OnExplodeFn', (inst: SlurtleInstance): void => {
  inst.SoundEmitter.KillSound('rattle');
  inst.worldServices?.fx?.spawn('explode_small_slurtle', inst.getPosition());
});

// Lua 81-94
const OnEatElement: Lua.OnEatElement = luaFunction('OnEatElement', (inst: SlurtleInstance, food): void => {
  const value = food.components.edible!.hungervalue;
  inst.stomach = inst.stomach + value;
  if (inst.stomach >= SPAWN_SLIME_VALUE) {
    let stacksize = 0;
    while (inst.stomach >= SPAWN_SLIME_VALUE) {
      inst.stomach = inst.stomach - SPAWN_SLIME_VALUE;
      stacksize = stacksize + 1;
    }
    const slime = inst.spawnItem({ itemId: 'slurtleslime', count: 1 });
    slime.copyPosition(inst.getPosition());
    slime.components.stackable.SetStackSize(stacksize);
  }
});

// Lua 96-98
const OnNotChanceLoot: Lua.OnNotChanceLoot = luaFunction('OnNotChanceLoot', (inst: SlurtleInstance): void => {
  inst.SoundEmitter.PlaySound('dontstarve/creatures/slurtle/shatter');
});

// Lua 100-102
const OnInit: Lua.OnInit = luaFunction('OnInit', (inst: SlurtleInstance): void => {
  inst.components.knownlocations.RememberLocation('home', inst.getPosition());
});

// Lua 104-107
const CustomOnHaunt: Lua.CustomOnHaunt = luaFunction('CustomOnHaunt', (inst: SlurtleInstance): boolean => {
  inst.components.periodicspawner.TrySpawn();
  return true;
});

/** health.lua SetVal's erosion of a dead slurtle that leaves no corpse, and the clip clock that sleeps with the entity. */
function BindDeathFadeAndClock(inst: SlurtleInstance): void {
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    1 / 30,
    inst,
  );
  inst.components.health.SetDeathFade(() => {
    inst.persists = false;
    inst.addTag('NOCLICK');
    inst.erosion.start(2);
  });
  inst.onRemove(() => inst.erosion.dispose());

  let shownStatus = inst.status.value;
  inst.onRemove(
    createRenderEffect(() => {
      const status = inst.status.get();
      if (status === shownStatus) {
        return;
      }
      shownStatus = status;
      untrack(() => {
        if (status === 'asleep') {
          inst.animstate.pause();
        } else if (status === 'active') {
          inst.animstate.resume();
        }
      });
    }),
  );
}

// Lua 109-191, on the master sim.
function commonfn(
  world: SlurtleWorld,
  position: ReadonlyVector3,
  sprites: SpriteResources,
  CONFIG: Config,
  tag: string,
  common_postinit?: (inst: SlurtleInstance) => void,
): SlurtleInstance {
  const clip = CONFIG.clips[CONFIG.initialClip].name;
  const inst = new SlurtleInstance(CONFIG.prefab, new SpriteState({ name: clip, billboard: true }));
  inst.setPosition(position.x, position.y, position.z);
  inst.BindWorld({
    getWatchWorldContent: world.getWatchWorldContent,
    restoreItem: world.restoreItem,
    spawnItem: world.spawnItem,
    groundMap: world.groundMap,
    player: world.player,
    fx: world.fx,
    fire: world.fire,
  });
  inst.spawnItem = world.spawnItem;

  // Lua 112-122. MakeCharacterPhysics is the definition's physics.
  inst.AddSoundEmitter();
  // Lua 115, 118
  inst.AddDynamicShadow().SetSize(2, 1.5);
  inst.setRotation(0);

  // Lua 124-125
  inst.AnimState.DeclareAnimationAssets([CONFIG.animationArchive], sprites.archives);
  inst.AnimState.SetBank(CONFIG.bank);
  inst.AnimState.SetBuild(CONFIG.buildArchive);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.BindPlayback(inst.animstate);

  // Lua 127-133
  inst.addTag('cavedweller');
  inst.addTag('animal');
  inst.addTag('explosive');
  inst.addTag(tag);

  // Lua 135-137
  if (common_postinit !== undefined) {
    common_postinit(inst);
  }

  // Lua 145-147. The components the graph reaches are added before it runs: startGraph starts it.
  addComponent(inst, 'locomotor', LocoMotor, { pathfinder: world.pathfinder });

  // Lua 149-151
  const eater = addComponent(inst, 'eater', Eater);
  eater.SetDiet(...CONFIG.diet);
  eater.SetOnEatFn((_inst, food) => {
    if (food instanceof ItemEntity) {
      OnEatElement(inst, food);
    }
  });

  // Lua 153-156
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'knownlocations', KnownLocations);

  // Lua 158
  inst.DoTaskInTime(0, OnInit);

  // Lua 160-165
  const periodicspawner = addComponent(
    inst,
    'periodicspawner',
    PeriodicSpawner,
    () => {
      world.spawnItem({ itemId: CONFIG.periodicspawner.prefab, count: 1 }).copyPosition(inst.getPosition());
      return { spawned: true };
    },
    () => Math.random(),
    world.getSlimePositions,
  );
  periodicspawner.SetRandomTimes(CONFIG.periodicspawner.basetime, CONFIG.periodicspawner.randtime);
  periodicspawner.SetDensityInRange(dstUnitsToWorld(CONFIG.periodicspawner.range), CONFIG.periodicspawner.density);
  periodicspawner.SetMinimumSpacing(dstUnitsToWorld(CONFIG.periodicspawner.spacing));
  periodicspawner.Start();

  // Lua 167-169. inventory.lua 60: the inventory drops what it holds on "death", also when that is the explosion's.
  addComponent(inst, 'thief', Thief);
  const inventory = addComponent(inst, 'inventory', Inventory, 15, world.dropItem, world.spawnItem);
  inst.ListenForEvent('death', () => inventory.DropEverything(true));

  // Lua 171-175. explosiverange stays in Lua units, which the component converts.
  const explosive = addComponent(
    inst,
    'explosive',
    Explosive,
    (center, radius) => inst.TheSim.FindEntities(center, radius, [], ['INLIMBO', 'notarget']),
    WORLD_SCALE,
  );
  explosive.explosiverange = CONFIG.explosive.range;
  explosive.lightonexplode = CONFIG.explosive.lightonexplode;
  explosive.SetOnExplodeFn(() => OnExplodeFn(inst));

  // Lua 177
  inst.ListenForEvent('ifnotchanceloot', () => OnNotChanceLoot(inst));

  // Lua 179-182
  MakeMediumFreezableCharacter(inst, CONFIG.freezable.symbol);
  const [burnable] = MakeMediumBurnableCharacter(inst, CONFIG.burnable.symbol);
  burnable.SetOnIgniteFn(() => OnIgniteFn(inst));
  burnable.SetOnExtinguishFn(() => OnExtinguishFn(inst));

  // Lua 184-185
  MakeHauntablePanic(inst);
  AddHauntableCustomReaction(inst, () => CustomOnHaunt(inst), true, false, true);

  // Lua 187-188: lastmeal and stomach start at 0 on the instance.
  return inst;
}

// Lua 202-206 and 241-245: the components both constructors add after commonfn.
function addCombatAndHealth(inst: SlurtleInstance, CONFIG: Config): void {
  const combat = addComponent(inst, 'combat', Combat);
  combat.hiteffectsymbol = CONFIG.hiteffectsymbol;
  combat.SetKeepTargetFunction((_inst, target) => target instanceof PrefabInstance && KeepTarget(inst, target));

  addComponent(inst, 'health', Health);
  BindDeathFadeAndClock(inst);
}

/** Lua 147: SetStateGraph("SGslurtle"), once the components the graph reaches are there. */
function startGraph(inst: SlurtleInstance, world: SlurtleWorld): void {
  inst.world = CreateBrainWorld(inst, { isPassableAtPoint: world.isWalkable });
  inst.SetStateGraph(entity => SlurtleStateGraph(entity));
}

// Lua 193-223. Not ported (Lua 196): scrapbook_removedeps.
function makeslurtle(world: SlurtleWorld, position: ReadonlyVector3, sprites: SpriteResources): SlurtleInstance {
  const CONFIG = SLURTLE_CONFIG;
  const inst = commonfn(world, position, sprites, CONFIG, 'slurtle');

  addCombatAndHealth(inst, CONFIG);
  startGraph(inst, world);
  inst.SetBrain(entity => new SlurtleBrain(entity));

  const { lootdropper, locomotor, explosive, health, combat } = inst.components;
  lootdropper.SetChanceLootTable(CONFIG.chanceLootTable);
  lootdropper.AddIfNotChanceLoot(CONFIG.ifNotChanceLoot);

  locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed);
  explosive.explosivedamage = CONFIG.explosive.damage;
  health.SetMaxHealth(CONFIG.health);
  combat.SetRange(dstUnitsToWorld(CONFIG.combat.range));
  combat.SetDefaultDamage(CONFIG.combat.damage);
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);

  inst.ListenForEvent('attacked', (_inst, data) => Slurtle_OnAttacked(inst, data));

  return inst;
}

// Lua 228-231. Not ported (Lua 230): scrapbook_overridedata.
const snurtle_common_postinit: Lua.snurtle_common_postinit = luaFunction(
  'snurtle_common_postinit',
  (inst: SlurtleInstance): void => {
    const { symbol, build, sourceSymbol } = SNURTLE_CONFIG.shell;
    inst.AnimState.OverrideSymbol(symbol, build, sourceSymbol);
  },
);

// Lua 232-259. Not ported (Lua 235): scrapbook_removedeps.
function makesnurtle(world: SlurtleWorld, position: ReadonlyVector3, sprites: SpriteResources): SlurtleInstance {
  const CONFIG = SNURTLE_CONFIG;
  const inst = commonfn(world, position, sprites, CONFIG, 'snurtle', snurtle_common_postinit);

  addCombatAndHealth(inst, CONFIG);
  startGraph(inst, world);
  inst.SetBrain(entity => new SlurtleSnailBrain(entity));

  const { lootdropper, locomotor, explosive, health } = inst.components;
  lootdropper.SetChanceLootTable(CONFIG.chanceLootTable);
  lootdropper.AddIfNotChanceLoot(CONFIG.ifNotChanceLoot);

  locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed);
  explosive.explosivedamage = CONFIG.explosive.damage;
  health.SetMaxHealth(CONFIG.health);

  inst.ListenForEvent('attacked', (_inst, data) => Snurtle_OnAttacked(inst, data));

  return inst;
}

export function slurtlePrefabs(world: SlurtleWorld): Record<SlurtleId, PrefabEntityDefinition<SlurtleInstance>> {
  const definition = (CONFIG: Config, make: typeof makeslurtle): PrefabEntityDefinition<SlurtleInstance> => ({
    assets: SLURTLE_ART,
    // health.lua's erosion of the dead slurtle fades it alone.
    assetOptions: { colour: [1, 1, 1], opacity: 1 },
    fn: (position, sprites) => make(world, position, sprites),
    physics: {
      make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
      radius: CONFIG.physics.radius,
      followBody: true,
    },
    // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
    onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
  });
  return {
    [SLURTLE_ID]: definition(SLURTLE_CONFIG, makeslurtle),
    [SNURTLE_ID]: definition(SNURTLE_CONFIG, makesnurtle),
  };
}

export const slurtleRegistration = {
  create: slurtlePrefabs,
  families: { slurtles: definePrefabIds([SLURTLE_ID, SNURTLE_ID], true) },
};
