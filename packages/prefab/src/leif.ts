import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { LeifBrain } from '../../brains/src/leifbrain';
import { AcidInfusible } from '../../componets/src/acidinfusible';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { Combat } from '../../componets/src/combat';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import type { Propagator } from '../../componets/src/propagator';
import { SanityAura } from '../../componets/src/sanityaura';
import { Sleeper } from '../../componets/src/sleeper';
import { LeifStateGraph, type LeifStateGraph as LeifGraph } from '../../stategraphs/src/SGLeif';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { spawnAcidSmokeFx } from './acidsmoke_fx';
import { addComponent } from './components';
import { LEIF_CONFIG as CONFIG } from './generated/leif.schema';
import type * as Lua from './generated/leif.schema';
import { LEIF_SPARSE_CONFIG } from './generated/leif_sparse.schema';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEmitter } from './soundEmitter';
import {
  MakeCharacterPhysics,
  MakeHauntableIgnite,
  MakeHugeFreezableCharacter,
  MakeLargeBurnableCharacter,
} from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

/** prefabs/leif.lua: the treeguard of the evergreens, and of the lumpy ones. */
export const LEIF_ID = CONFIG.prefab;
export const LEIF_SPARSE_ID = LEIF_SPARSE_CONFIG.prefab;
export const LEIF_IDS = [LEIF_ID, LEIF_SPARSE_ID] as const;
export type LeifId = (typeof LEIF_IDS)[number];
const { tuning } = CONFIG;

/** TheWorld and SpawnPrefab as leif.lua, SGLeif.lua and leifbrain.lua reach them. */
export type LeifWorld = Pick<PrefabWorldContext, 'physics' | 'pathfinder'> &
  Required<Pick<PrefabWorldContext, 'getWatchWorldContent' | 'player' | 'worldEvents'>> &
  Pick<PrefabWorldContext, 'fire'> & {
    fx: Pick<import('./world_fx').WorldFx, 'spawn' | 'shatter' | 'collapse'>;
    isWalkable(position: Vector3): boolean;
    spawnLoot: LootSpawn;
  };

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
/** Each clip's anim.bin frame rate; the clips whose sides differ in length count the first facing's frames. */
const FRAME_RATES = new Map<string, number>(
  Object.values(CONFIG.clips).map(({ name, frames }) => [
    name,
    (typeof frames === 'number' ? frames : frames.down) / CONFIG.clipSeconds[name],
  ]),
);

const leifArt = ({ buildArchive }: { readonly buildArchive: string }) => ({
  animationArchive: CONFIG.animationArchive,
  extraAnimationArchives: CONFIG.extraAnimationArchives,
  buildArchives: [buildArchive, 'frozen.zip'],
  bank: CONFIG.bank,
});
/** Lua 3-12, with frozen.zip for the frozen states' swap_frozen symbol. */
export const LEIF_ART = {
  [LEIF_ID]: leifArt(CONFIG),
  [LEIF_SPARSE_ID]: leifArt(LEIF_SPARSE_CONFIG),
} as const;

/** leif.lua's inst: the fields common_fn keeps on it, and the clip clock its stategraph waits on. */
export class LeifInstance extends PrefabInstance {
  get id() {
    return String(this.entityId);
  }
  declare readonly components: PrefabInstance['components'] & {
    acidinfusible: AcidInfusible;
    burnable: Burnable;
    combat: Combat;
    freezable: Freezable;
    hauntable: Hauntable;
    health: Health;
    inspectable: Inspectable;
    locomotor: LocoMotor;
    lootdropper: LootDropper;
    propagator: Propagator;
    sanityaura: SanityAura;
    sleeper: Sleeper;
  };
  declare sg: LeifGraph;
  declare brain: LeifBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  declare DynamicShadow: import('./dynamicShadow').DynamicShadow;
  world!: BrainWorld;
  animstate!: AnimPlayback;
  erosion!: ErodeAway;
  /** Where spawn_electrocute_fx would draw; the electrocute fx is not ported. */
  override_combat_fx_size?: string;
  override_combat_fx_height?: string;
  _last_hitreact_time?: number;
  /** The scale SetLeifScale gave it, unless 1. */
  _scale?: number;
  SetLeifScale = SetLeifScale;
  // conventions-allow instance-method: GetTime(), read by the brain and the stategraph.
  getTime(): number {
    return GetTime();
  }
  // conventions-allow instance-method: math.random(), read by the brain and the stategraph.
  random(): number {
    return Math.random();
  }
  // conventions-allow instance-method: EntityScript:DropDeathLoot; SGLeif's death drops the loot itself.
  DropDeathLoot(): void {
    this.components.lootdropper.DropLoot(this.getPosition());
  }
  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }
  // conventions-allow instance-method: Transform.SetFourFaced projects the rotation onto the sprite.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

// Lua 21-36
const SetLeifScale: Lua.SetLeifScale = luaFunction('SetLeifScale', (inst: LeifInstance, scale: number): void => {
  inst._scale = scale !== 1 ? scale : undefined;

  inst.setScale(scale, scale, scale);
  inst.physics.SetCapsule(CONFIG.physics.radius * scale, 1);
  inst.DynamicShadow.SetSize(4 * scale, 1.5 * scale);

  inst.components.locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed * scale);

  inst.components.combat.SetDefaultDamage(tuning.LEIF_DAMAGE * scale);
  inst.components.combat.SetRange(dstUnitsToWorld(CONFIG.combat.range * scale));

  const health_percent = inst.components.health.GetPercent();
  inst.components.health.SetMaxHealth(tuning.LEIF_HEALTH * scale);
  inst.components.health.SetPercent(health_percent, true);
});

// Lua 38-42
const onpreloadfn: Lua.onpreloadfn = luaFunction('onpreloadfn', (inst: LeifInstance, data): void => {
  if (data !== undefined && data.leifscale !== undefined) {
    SetLeifScale(inst, data.leifscale);
  }
});

// Lua 44-59
const onloadfn: Lua.onloadfn = luaFunction('onloadfn', (inst: LeifInstance, data): void => {
  if (data !== undefined) {
    if (data.hibernate) {
      inst.components.sleeper.hibernate = true;
    }
    if (data.sleep_time !== undefined) {
      inst.components.sleeper.testtime = data.sleep_time;
    }
    if (data.sleeping) {
      inst.components.sleeper.GoToSleep();
    }
    if (data.houndfriend) {
      inst.addTag('houndfriend');
    }
  }
});

// Lua 61-76
const onsavefn: Lua.onsavefn = luaFunction('onsavefn', (inst: LeifInstance, data): void => {
  if (inst._scale !== undefined) {
    data.leifscale = inst._scale;
  }

  // for surprise
  if (inst.hasTag('houndfriend')) {
    data.houndfriend = true;
  }

  if (inst.components.sleeper.IsAsleep()) {
    data.sleeping = true;
    data.sleep_time = inst.components.sleeper.testtime;
  }

  if (inst.components.sleeper.IsHibernating()) {
    data.hibernate = true;
  }
});

// Lua 78-80
const CalcSanityAura: Lua.CalcSanityAura = luaFunction('CalcSanityAura', (inst: LeifInstance): number =>
  inst.components.combat.target !== undefined ? -tuning.SANITYAURA_LARGE : -tuning.SANITYAURA_MED,
);

// Lua 82-86
const OnBurnt: Lua.OnBurnt = luaFunction('OnBurnt', (inst: LeifInstance): void => {
  if (inst.components.propagator && inst.components.health && !inst.components.health.IsDead()) {
    inst.components.propagator.acceptsheat = true;
  }
});

// Lua 88-90
const OnAttacked: Lua.OnAttacked = luaFunction('OnAttacked', (inst: LeifInstance, data): void => {
  inst.components.combat.SetTarget(data.attacker);
});

/** health.lua SetVal's erosion of a dead leif, and the clip clock that sleeps with the entity. */
function BindDeathFadeAndClock(inst: LeifInstance): void {
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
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

/** Lua 92-205: common_fn on the master sim, in its order; the build is the definition's assets. */
function common_fn(
  prefab: LeifId,
  world: LeifWorld,
  position: ReadonlyVector3,
  sprites: SpriteResources,
): LeifInstance {
  const clip = CONFIG.clips[CONFIG.initialClip].name;
  const inst = new LeifInstance(prefab, new SpriteState({ name: clip, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({
    getWatchWorldContent: world.getWatchWorldContent,
    fx: world.fx,
    fire: world.fire,
    player: world.player,
    worldEvents: world.worldEvents,
  });
  inst.world = CreateBrainWorld(inst, { isPassableAtPoint: world.isWalkable });

  // Lua 95-104. MakeCharacterPhysics (Lua 101) is the definition's physics.
  inst.AddSoundEmitter();
  // Lua 98, 103
  inst.AddDynamicShadow().SetSize(4, 1.5);
  inst.setRotation(0);

  // Lua 106-113
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 115-117
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.BindPlayback(inst.animstate);
  inst.AnimState.PlayAnimation(clip, CONFIG.initialLoop);

  // Lua 126-127
  inst.override_combat_fx_size = CONFIG.combatFx.size;
  inst.override_combat_fx_height = CONFIG.combatFx.height;

  // Lua 129-130
  const color = 0.5 + Math.random() * 0.5;
  inst.sprite.setMultColour([color, color, color, 1]);

  // Lua 134-136
  inst.OnPreLoad = onpreloadfn as typeof inst.OnPreLoad;
  inst.OnLoad = onloadfn as typeof inst.OnLoad;
  inst.OnSave = onsavefn as typeof inst.OnSave;

  // Lua 140-141
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, { pathfinder: world.pathfinder });
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed);

  // Lua 144-145
  inst.SetStateGraph(entity => LeifStateGraph(entity));
  inst.sg.mem.burn_on_electrocute = true;

  // Lua 149-150
  addComponent(inst, 'sanityaura', SanityAura).aurafn = () => CalcSanityAura(inst);

  // Lua 152-155
  const [burnable, propagator] = MakeLargeBurnableCharacter(inst, CONFIG.burnable.fxSymbol);
  burnable.flammability = tuning.LEIF_FLAMMABILITY;
  burnable.SetOnBurntFn(() => OnBurnt(inst));
  propagator.acceptsheat = true;

  // Lua 157
  MakeHugeFreezableCharacter(inst, CONFIG.freezable.shatterSymbol);

  // Lua 159-163
  const health = addComponent(inst, 'health', Health);
  health.SetMaxHealth(CONFIG.health);
  burnable.SetBurnTime(CONFIG.burnable.burnTime);
  health.fire_damage_scale = CONFIG.fireDamageScale;
  BindDeathFadeAndClock(inst);

  // Lua 166-171
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetDefaultDamage(CONFIG.combat.damage);
  combat.playerdamagepercent = CONFIG.combat.playerDamagePercent;
  combat.hiteffectsymbol = CONFIG.combat.hitEffectSymbol;
  combat.SetRange(dstUnitsToWorld(CONFIG.combat.range));
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);

  // Lua 174
  MakeHauntableIgnite(inst);

  // Lua 177-178
  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, () => inst.random(), WORLD_SCALE);
  sleeper.SetResistance(CONFIG.sleeper.resistance);

  // Lua 182-183
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetLoot(CONFIG.loot);

  // Lua 187. Not ported (Lua 188): inspectable:RecordViews(), which fills the scrapbook's recorded views.
  addComponent(inst, 'inspectable', Inspectable);

  // Not ported (Lua 191): drownable.

  // Lua 194-196
  const acidinfusible = addComponent(inst, 'acidinfusible', AcidInfusible, world.getWatchWorldContent);
  acidinfusible.SetFXLevel(CONFIG.acid.fxLevel);
  acidinfusible.SetFXSpawner(() => spawnAcidSmokeFx(inst, sprites));
  acidinfusible.SetMultipliers(CONFIG.acid.multipliers);

  // Lua 198-200. The instance holds SetLeifScale (Lua 202).
  inst.SetBrain(entity => new LeifBrain(entity));
  inst.ListenForEvent('attacked', (_inst, data) => OnAttacked(inst, data));

  return inst;
}

export function leifPrefabs(world: LeifWorld): Record<LeifId, PrefabEntityDefinition<LeifInstance>> {
  const definition = (prefab: LeifId): PrefabEntityDefinition<LeifInstance> => ({
    assets: LEIF_ART[prefab],
    // Each leif draws in its own grey, and health.lua's erosion fades a dead one alone.
    assetOptions: { colour: [1, 1, 1], opacity: 1 },
    fn: (position, sprites) => common_fn(prefab, world, position, sprites),
    physics: {
      make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
      radius: CONFIG.physics.radius,
      followBody: true,
    },
    // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
    onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
  });
  return { [LEIF_ID]: definition(LEIF_ID), [LEIF_SPARSE_ID]: definition(LEIF_SPARSE_ID) };
}

export const leifRegistration = {
  create: leifPrefabs,
  families: { leifs: definePrefabIds(LEIF_IDS, true) },
};
