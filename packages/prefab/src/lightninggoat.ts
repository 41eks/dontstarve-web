import { ConstrainToWorld } from './worldBounds';
import { definePrefabIds } from './prefabRegistration';
import { addComponent } from './components';
import * as THREE from 'three';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { GetTime } from '@dontstarve-web/signals';
import type { ItemEntity } from '../../inventory/src';
import type { BrainWorld } from '../../behaviours/src/types';
import { FindEntity } from '../../behaviours/src/simutil';
import type { Burnable } from '../../componets/src/burnable';
import { Combat, ELECTRIC_DAMAGE_MULT, ELECTRIC_WET_DAMAGE_MULT, type CombatInst } from '../../componets/src/combat';
import { InventoryIsInsulated, IsEntityElectricImmune, IsRangedWeapon } from '../../componets/src/componentutil';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import { luaFunction } from '../../componets/src/luaTrace';
import type { Propagator } from '../../componets/src/propagator';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Sleeper } from '../../componets/src/sleeper';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { Timer } from '../../componets/src/timer';
import { LocoMotor } from '../../componets/src/locomotor';
import { KnownLocations } from '../../componets/src/knownlocations';
import { HerdMember } from '../../componets/src/herdmember';
import { herdSpawn } from './herds';
import { SaltLicker } from '../../componets/src/saltlicker';
import { ElectricAttacks } from '../../componets/src/electricattacks';
import { LightningGoatBrain } from '../../brains/src/lightninggoatbrain';
import { LightningGoatStateGraph } from '../../stategraphs/src/SGlightninggoat';
import { PrefabInstance, type EntityTask, type PrefabComponents, type PrefabEntityDefinition } from './prefabInstance';
import { animationLengths } from './animationTimings';
import {
  MakeCharacterPhysics,
  MakeHauntablePanic,
  MakeMediumBurnableCharacter,
  MakeMediumFreezableCharacter,
  WORLD_SCALE,
} from './standardcomponents';
import { LIGHTNINGGOAT_CONFIG as CONFIG } from './generated/lightninggoat.schema';
import type * as Lua from './generated/lightninggoat.schema';
import type { SoundEmitter } from './soundEmitter';
import { CreateBrainWorld } from './shadowcreature';
import { TheWorld } from './TheWorld';
import { WatchWorldState } from './watchWorldState';

export const LIGHTNINGGOAT_ID = CONFIG.prefab;

/** MakeCharacterPhysics(inst, 100, .5). */
export const LIGHTNING_GOAT_RADIUS = dstUnitsToWorld(CONFIG.physics.radius);

/** inst.Light, Lua 226-230. */
const LIGHT = { ...CONFIG.light, radius: dstUnitsToWorld(CONFIG.light.radius) };

// Lua 22-35
for (const [name, table] of Object.entries(CONFIG.lootTables)) {
  SetSharedLootTable(name, table);
}

/** lightninggoat.lua OnSave: data.charged and data.chargeleft only exist while the goat is charged. */
export interface LightningGoatSaveState {
  charged: true;
  chargeleft: number;
}

type LightningGoatComponents = PrefabComponents & {
  health: Health;
  combat: Combat;
  sleeper: Sleeper;
  lootdropper: LootDropper;
  inspectable: Inspectable;
  knownlocations: KnownLocations;
  herdmember: HerdMember;
  timer: Timer;
  saltlicker: SaltLicker;
  burnable: Burnable;
  propagator: Propagator;
  freezable: Freezable;
  locomotor: LocoMotor;
  hauntable: Hauntable;
  electricattacks?: ElectricAttacks;
};

const CLIP_LENGTHS: ReadonlyMap<string, number> = new Map(
  CONFIG.animationArchives.flatMap(bank => [...animationLengths(bank)]).reverse(),
);
/**
 * lightninggoat.lua SetBank("lightning_goat") over its basic and actions archives, with the build setcharged swaps for the
 * shocked one, and AnimState:Hide("fx") until it is charged. frozen.zip holds swap_frozen, which the frozen states override.
 */
export const LIGHTNING_GOAT_ART = {
  animationArchive: CONFIG.animationArchives[0],
  extraAnimationArchives: CONFIG.animationArchives.slice(1),
  buildArchives: [CONFIG.build, CONFIG.chargedBuild, 'frozen.zip'],
  bank: CONFIG.bank,
  hiddenLayers: [...CONFIG.hiddenLayers],
};

/** lightninggoat.lua: the fields it keeps on inst, and the engine's Physics and AnimState the stategraph and locomotor drive. */
export class LightningGoatInstance extends PrefabInstance {
  declare readonly components: LightningGoatComponents;
  declare brain: LightningGoatBrain | undefined;
  /** inst.charged / inst.chargeleft. */
  charged = false;
  chargeleft: number | undefined;
  /** TheWorld as the brain's behaviours read it. */
  world!: BrainWorld;
  /** SGlightninggoat.lua idle's periodic jacobshorn. */
  jacobsladdersfxtask?: EntityTask;
  /** Lua 285: inst.setcharged, which the item that charges a goat calls. */
  setcharged!: (instant?: boolean) => void;
  /** health.lua's ErodeAway, which the corpse state also starts. */
  erosion!: ErodeAway;
  /** The engine's AnimState queue: the stategraph's animover/animqueueover come from game time, not from drawing. */
  readonly animstate: AnimPlayback;
  /** SetStateGraph("SGlightninggoat"). */
  declare sg: LightningGoatStateGraph;
  declare SoundEmitter: SoundEmitter;

  constructor() {
    super(LIGHTNINGGOAT_ID, new SpriteState({ name: CONFIG.clips.idle_loop.name, billboard: true }));
    this.animstate = new AnimPlayback(CLIP_LENGTHS, event => this.PushEvent(event));
    this.AnimState.BindPlayback(this.animstate);
  }

  // conventions-allow instance-method: GetTime(), which the brain and its behaviours call on inst.
  getTime(): number {
    return GetTime();
  }
  // conventions-allow instance-method: math.random, which the brain's behaviours call on inst.
  random(): number {
    return Math.random();
  }
  // conventions-allow instance-method: EntityScript:DropDeathLoot; deathloothandler is not ported.
  DropDeathLoot(): void {
    this.components.lootdropper.DropLoot(this.getPosition());
  }
  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }
}

// Lua 36-39
const RETARGET_MUST_TAGS = ['_combat'];
const RETARGET_CANT_TAGS = ['lightninggoat', 'wall'];
const RETARGET_WALL_MUST_TAGS = ['_combat', 'wall'];
const RETARGET_WALL_CANT_TAGS = ['lightninggoat'];
const TARGET_DIST = dstUnitsToWorld(CONFIG.combat.retarget.dist);

/** The nearest it can fight within LIGHTNING_GOAT_TARGET_DIST, by the tags of RetargetFn and KeepTargetFn. */
const findTarget = (inst: LightningGoatInstance, musttags: string[], canttags: string[]) =>
  FindEntity(
    inst,
    TARGET_DIST,
    guy => inst.components.combat.CanTarget(guy as unknown as CombatInst),
    musttags,
    canttags,
  ) as unknown as CombatInst | undefined;

// Lua 40-64
const RetargetFn: Lua.RetargetFn = luaFunction('RetargetFn', (inst: LightningGoatInstance) => {
  if (inst.charged) {
    return (
      // Look for non-wall targets first
      findTarget(inst, RETARGET_MUST_TAGS, RETARGET_CANT_TAGS) ??
      // If none, look for walls
      findTarget(inst, RETARGET_WALL_MUST_TAGS, RETARGET_WALL_CANT_TAGS)
    );
  }
  return undefined;
});

// Lua 66-82
const KeepTargetFn: Lua.KeepTargetFn = luaFunction('KeepTargetFn', (inst: LightningGoatInstance, target) => {
  if (target.hasTag('wall')) {
    // Don't keep wall target if a non-wall target is available
    return findTarget(inst, RETARGET_MUST_TAGS, RETARGET_CANT_TAGS) === undefined;
  }
  // Don't keep target if we chased too far from our herd
  const herd = inst.components.herdmember?.GetHerd();
  return herd === undefined || inst.IsNear(herd, dstUnitsToWorld(CONFIG.combat.chaseDist));
});

// Lua 84-98
const discharge: Lua.discharge = luaFunction('discharge', (inst: LightningGoatInstance) => {
  inst.removeTag('charged');
  inst.removeTag('electricdamageimmune');

  inst.components.electricattacks?.RemoveSource(inst);

  inst.components.lootdropper.SetChanceLootTable('lightninggoat');
  inst.sg.goToState('discharge');
  inst.AnimState.ClearBloomEffectHandle();
  inst.charged = false;
  inst.light.set(null);
  inst.chargeleft = undefined;
});

// Lua 100-107
const ReduceCharges: Lua.ReduceCharges = luaFunction('ReduceCharges', (inst: LightningGoatInstance) => {
  if (inst.chargeleft !== undefined) {
    inst.chargeleft = inst.chargeleft - 1;
    if (inst.chargeleft <= 0) {
      discharge(inst);
    }
  }
});

// Lua 109-131
const setcharged: Lua.setcharged = luaFunction('setcharged', (inst: LightningGoatInstance, instant) => {
  if (inst.components.health !== undefined && !inst.components.health.IsDead()) {
    inst.addTag('charged');
    inst.addTag('electricdamageimmune');

    const electricattacks = inst.components.electricattacks ?? addComponent(inst, 'electricattacks', ElectricAttacks);
    electricattacks.AddSource(inst);

    inst.components.lootdropper.SetChanceLootTable('chargedlightninggoat');
    inst.sprite.setBuildArchive(CONFIG.chargedBuild);
    inst.sprite.showLayer('fx');
    if (!instant) {
      inst.sg.goToState('shocked');
    }
    inst.AnimState.SetBloomEffectHandle();
    inst.charged = true;
    inst.chargeleft = CONFIG.chargeleft;
    inst.light.set(LIGHT);
    // Nothing stops watching: one charged again before it discharged, or since, loses a charge a day for each time.
    WatchWorldState(inst, TheWorld.state.cycles, () => ReduceCharges(inst));
  }
});

// Lua 133-135
const IsChargedGoat: Lua.IsChargedGoat = luaFunction(
  'IsChargedGoat',
  (dude: PrefabInstance) => dude.hasTag('lightninggoat') && dude.hasTag('charged'),
);

// Lua 137-159
const OnAttacked: Lua.OnAttacked = luaFunction('OnAttacked', (inst: LightningGoatInstance, data) => {
  const attacker = data?.attacker as (PrefabInstance & CombatInst) | undefined;
  if (attacker !== undefined) {
    const weapon = data.weapon as ItemEntity | undefined;
    if (inst.charged) {
      if (
        attacker.components.health !== undefined &&
        !attacker.components.health.IsDead() &&
        data.stimuli !== 'soul' &&
        !IsRangedWeapon(weapon) &&
        !InventoryIsInsulated(attacker.components.inventory) &&
        !attacker.hasTag('catapult')
      ) {
        let damage_mult = 1;
        if (!IsEntityElectricImmune(attacker)) {
          damage_mult = ELECTRIC_DAMAGE_MULT + ELECTRIC_WET_DAMAGE_MULT * attacker.GetWetMultiplier();
        }
        attacker.components.combat!.GetAttacked(inst, damage_mult * CONFIG.combat.damage, undefined, 'electric');
      }
    } else if (data.stimuli === 'electric' || weapon?.components.weapon?.stimuli === 'electric') {
      setcharged(inst, undefined);
    }

    const { range, max } = CONFIG.combat.shareTarget;
    inst.components.combat.SetTarget(attacker);
    inst.components.combat.ShareTarget(
      attacker,
      dstUnitsToWorld(range),
      dude => IsChargedGoat(dude as unknown as PrefabInstance),
      max,
    );
  }
});

// Lua 161-163
const OnElectrocute: Lua.OnElectrocute = luaFunction('OnElectrocute', (inst: LightningGoatInstance) => {
  setcharged(inst, undefined); // don't accidentally pass data as 2nd param to setcharged
});

// Lua 165-167
const onspawnedforhunt: Lua.onspawnedforhunt = luaFunction('onspawnedforhunt', (inst: LightningGoatInstance) => {
  TheWorld.PushEvent('ms_sendlightningstrike', inst.getPosition().clone());
});

// Lua 169-174
const OnSave: Lua.OnSave = (inst, data) => {
  if (inst.charged) {
    data.lightninggoat = { charged: true, chargeleft: inst.chargeleft! };
  }
};

// Lua 176-181
const OnLoad: Lua.OnLoad = (inst, data) => {
  const saved = data.lightninggoat;
  if (saved?.charged && saved.chargeleft) {
    setcharged(inst, true);
    inst.chargeleft = saved.chargeleft;
  }
};

// Lua 183-185
const getstatus: Lua.getstatus = inst => (inst.charged ? 'CHARGED' : undefined);

/** Lua 187-306. saltlicker is minimal: salt licks are not ported. */
function fn(sprites: SpriteResources): LightningGoatInstance {
  const inst = new LightningGoatInstance();
  // Its bloom and the frozen states' swap_frozen are drawn from the AnimState.
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.world = CreateBrainWorld();
  // Lua 190-208. MakeCharacterPhysics is the definition's physics, SetBank, SetBuild and Hide("fx") its assets.
  inst.AddSoundEmitter();
  inst.AddDynamicShadow().SetSize(CONFIG.shadow.width, CONFIG.shadow.height);
  inst.SetFourFaced();

  // Lua 212-224
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 240-241
  const health = addComponent(inst, 'health', Health);
  health.SetMaxHealth(CONFIG.health);

  // Lua 245-253
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetDefaultDamage(CONFIG.combat.damage);
  combat.SetRange(dstUnitsToWorld(CONFIG.combat.range));
  combat.hiteffectsymbol = CONFIG.combat.hitEffectSymbol;
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  combat.SetRetargetFunction(CONFIG.combat.retarget.period, () => RetargetFn(inst));
  combat.SetKeepTargetFunction((_, target) => target !== undefined && KeepTargetFn(inst, target));
  combat.SetHurtSound(CONFIG.combat.hurtSound);

  // Lua 256-257
  addComponent(inst, 'sleeper', Sleeper, () => inst.random(), WORLD_SCALE).SetResistance(CONFIG.sleeper.resistance);

  // Lua 261-262
  addComponent(inst, 'lootdropper', LootDropper).SetChanceLootTable('lightninggoat');

  // Lua 266-267
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => getstatus(inst);

  // Lua 271-273
  addComponent(inst, 'knownlocations', KnownLocations);
  addComponent(inst, 'herdmember', HerdMember, herdSpawn).SetHerdPrefab(CONFIG.herdPrefab);

  // Lua 277
  inst.ListenForEvent('attacked', (_, data) => OnAttacked(inst, data));

  // Lua 281-283
  addComponent(inst, 'timer', Timer);
  addComponent(inst, 'saltlicker', SaltLicker).SetUp(CONFIG.saltlickUses);

  // Lua 287-288
  MakeMediumBurnableCharacter(inst, CONFIG.burnable.fxSymbol);
  MakeMediumFreezableCharacter(inst, CONFIG.freezable.shatterSymbol);

  inst.ListenForEvent('spawnedforhunt', (_, data) => onspawnedforhunt(inst, data));

  inst.ListenForEvent('electrocute', () => OnElectrocute(inst));
  inst.ListenForEvent('lightningstrike', () => setcharged(inst, undefined));
  inst.setcharged = instant => setcharged(inst, instant);

  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad;

  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    arriveDistance: 0.15 * WORLD_SCALE,
  });
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.locomotor.walkspeed);
  locomotor.runspeed = dstUnitsToWorld(CONFIG.locomotor.runspeed);

  MakeHauntablePanic(inst);

  // simutil.lua ErodeAway, which health.lua SetVal starts for the dead.
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
    inst,
  );
  health.SetDeathFade(() => {
    inst.persists = false;
    inst.addTag('NOCLICK');
    inst.erosion.start(2);
  });

  inst.SetStateGraph(entity => LightningGoatStateGraph(entity));
  inst.SetBrain(entity => new LightningGoatBrain(entity));

  inst.onRemove(() => {
    inst.erosion.dispose();
    inst.animstate.dispose();
    inst.light.set(null);
  });
  return inst;
}

/** The engine's physics step: the goat follows its body. Its locomotor and brain update themselves. */
function OnUpdate(inst: LightningGoatInstance): void {
  if (inst.status.value !== 'active') {
    return;
  }
  const body = inst.physicsBody;
  if (body) {
    const position = new THREE.Vector3(body.position.x, 0, body.position.z);
    ConstrainToWorld(position, LIGHTNING_GOAT_RADIUS);
    inst.setPosition(position.x, 0, position.z);
    if (body.position.x !== position.x || body.position.z !== position.z) {
      body.position.x = position.x;
      body.position.z = position.z;
      body.aabbNeedsUpdate = true;
    }
  }
}

/** The Prefab lightninggoat.lua returns, drawn from its shared archives over its plain and shocked builds. */
export function lightningGoatPrefabs(): Readonly<
  Record<typeof LIGHTNINGGOAT_ID, PrefabEntityDefinition<LightningGoatInstance>>
> {
  return {
    [LIGHTNINGGOAT_ID]: {
      fn: (position, sprites) => {
        const inst = fn(sprites);
        const placed = new THREE.Vector3(position.x, 0, position.z);
        ConstrainToWorld(placed, LIGHTNING_GOAT_RADIUS);
        inst.copyPosition(placed);
        return inst;
      },
      assets: LIGHTNING_GOAT_ART,
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
      },
      onSpawned: inst => {
        inst.StartUpdatingComponent({ OnUpdate: () => OnUpdate(inst) });
      },
    },
  };
}

export const lightningGoatRegistration = {
  create: lightningGoatPrefabs,
  families: { lightningGoats: definePrefabIds([LIGHTNINGGOAT_ID], true) },
};
