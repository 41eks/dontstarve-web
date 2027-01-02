import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import type { BrainWorld } from '../../behaviours/src/types';
import { KnightBrain } from '../../brains/src/knightbrain';
import { Drownable } from '../../componets/src/drownable';
import { AcidInfusible } from '../../componets/src/acidinfusible';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { Combat } from '../../componets/src/combat';
import { Embarker } from '../../componets/src/embarker';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Follower } from '../../componets/src/follower';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import type { Propagator } from '../../componets/src/propagator';
import { Sleeper } from '../../componets/src/sleeper';
import { KnightStateGraph, type KnightStateGraph as KnightGraph } from '../../stategraphs/src/SGknight';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { spawnAcidSmokeFx } from './acidsmoke_fx';
import * as clockwork_common from './clockwork_common';
import { ClockworkInstance } from './clockwork_common';
import { addComponent } from './components';
import { KNIGHT_CONFIG as CONFIG } from './generated/knight.schema';
import { KNIGHT_NIGHTMARE_CONFIG as NIGHTMARE } from './generated/knight_nightmare.schema';
import type * as Lua from './generated/knight.schema';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEmitter } from './soundEmitter';
import {
  MakeCharacterPhysics,
  MakeHauntablePanic,
  MakeMediumBurnableCharacter,
  MakeMediumFreezableCharacter,
} from './standardcomponents';
import type { ReadonlyVector3 } from './transform';

/**
 * prefabs/knight.lua: MakeKnight with the normal and the nightmare postinits. Not ported: knight_yoth (HORSEMEN and the YOTH_*
 * functions, Lua 211-622) and the ruinsrespawners (onruinsrespawn, Lua 626-630).
 */
export const KNIGHT_ID = CONFIG.prefab;
export const KNIGHT_NIGHTMARE_ID = NIGHTMARE.prefab;

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
/** Each clip's anim.bin frame rate: its frames over its seconds. */
const FRAME_RATES = new Map<string, number>(
  Object.values(CONFIG.clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]]),
);

/** Lua 4-10, and frozen.zip for the frozen states' swap_frozen symbol. */
export const KNIGHT_ART = {
  animationArchive: CONFIG.animationArchive,
  buildArchives: [CONFIG.buildArchive, 'frozen.zip'],
  bank: CONFIG.bank,
};
export const KNIGHT_NIGHTMARE_ART = { ...KNIGHT_ART, buildArchives: [NIGHTMARE.buildArchive, 'frozen.zip'] };

// Lua 59-63
SetSharedLootTable(KNIGHT_ID, CONFIG.lootTable);
SetSharedLootTable(NIGHTMARE.loot.table, NIGHTMARE.loot.entries);

/** knight.lua's inst: the fields fn keeps on it, and the engine's AnimState clock its stategraph waits on. */
export class KnightInstance extends ClockworkInstance {
  declare readonly components: ClockworkInstance['components'] & {
    combat: Combat;
    inspectable: Inspectable;
    lootdropper: LootDropper;
    locomotor: LocoMotor;
    embarker: Embarker;
    sleeper: Sleeper;
    burnable: Burnable;
    propagator: Propagator;
    drownable: Drownable;
    freezable: Freezable;
    hauntable: Hauntable;
    /** Of the nightmare one. */
    acidinfusible?: AcidInfusible;
  };
  declare sg: KnightGraph;
  declare brain: KnightBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  erosion!: ErodeAway;
  /** Where spawn_electrocute_fx would draw; the electrocute fx is not ported. */
  override_combat_fx_height?: string;
  /** For sound paths: "dontstarve/creatures/knight"..inst.kind.."/<event>". */
  kind: typeof CONFIG.kind | typeof NIGHTMARE.kind = CONFIG.kind;
  /** knightbrain.lua ShouldDodge's longer hit recovery while it runs from its target. */
  hit_recovery?: number;

  // conventions-allow instance-method: GetTime(), read by the brain and the stategraph.
  getTime(): number {
    return GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain and the stategraph.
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

// Lua 82-84
const Retarget: Lua.Retarget = luaFunction('Retarget', (inst: KnightInstance) =>
  clockwork_common.Retarget(inst, CONFIG.combat.retarget.dist),
);

// Lua 174-176. SetBuild is the definition's assets.
const normal_common_postinit: Lua.normal_common_postinit = luaFunction('normal_common_postinit', () => {});

// Lua 178-184
const normal_master_postinit: Lua.normal_master_postinit = luaFunction(
  'normal_master_postinit',
  (inst: KnightInstance): void => {
    inst.components.lootdropper.SetChanceLootTable(KNIGHT_ID);

    clockwork_common.InitHomePosition(inst);
    clockwork_common.MakeBefriendable(inst);
    clockwork_common.MakeHealthRegen(inst, CONFIG.regen);
  },
);

// Lua 191-196. SetBuild is the definition's assets.
const nightmare_common_postinit: Lua.nightmare_common_postinit = luaFunction(
  'nightmare_common_postinit',
  (inst: KnightInstance): void => {
    inst.addTag('cavedweller');
    inst.addTag('shadow_aligned');
  },
);

// Lua 198-207
const nightmare_master_postinit: Lua.nightmare_master_postinit = luaFunction(
  'nightmare_master_postinit',
  (inst: KnightInstance): void => {
    const acidinfusible = addComponent(inst, 'acidinfusible', AcidInfusible);
    acidinfusible.SetFXLevel(NIGHTMARE.acidinfusible.fxLevel);
    acidinfusible.SetMultipliers(NIGHTMARE.acidinfusible.multipliers);

    inst.kind = NIGHTMARE.kind;
    inst.components.lootdropper.SetChanceLootTable(NIGHTMARE.loot.table);

    clockwork_common.InitHomePosition(inst);
    clockwork_common.MakeBefriendable(inst);
  },
);

/** What MakeKnight's callers pass it. */
interface KnightKind {
  name: typeof KNIGHT_ID | typeof KNIGHT_NIGHTMARE_ID;
  common_postinit(inst: KnightInstance): void;
  master_postinit(inst: KnightInstance): void;
}

/** Lua 87-167: MakeKnight's fn on the master sim, in its order. */
function fn(
  { name, common_postinit, master_postinit }: KnightKind,
  position: ReadonlyVector3,
  sprites: SpriteResources,
): KnightInstance {
  const inst = new KnightInstance(name, new SpriteState({ name: CONFIG.clips.idle_loop.name, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({});
  inst.world = CreateBrainWorld();

  // Lua 90-102. MakeCharacterPhysics (Lua 96-97) is the definition's physics and SetBank its assets.
  inst.AddSoundEmitter();
  // Lua 93, 99
  inst.AddDynamicShadow().SetSize(1.5, 0.75);
  inst.SetFourFaced();
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, event => inst.PushEvent(event), FRAME_RATES);
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());

  // Lua 104-107
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 109-111
  common_postinit(inst);

  // Lua 119-120
  inst.override_combat_fx_height = CONFIG.combatFxHeight;
  inst.kind = CONFIG.kind; // for sound paths

  // Lua 122-128
  const combat = addComponent(inst, 'combat', Combat);
  combat.hiteffectsymbol = CONFIG.combat.hitEffectSymbol;
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  combat.SetRange(dstUnitsToWorld(CONFIG.combat.range), dstUnitsToWorld(CONFIG.combat.hitRange));
  combat.SetDefaultDamage(CONFIG.combat.damage);
  combat.SetRetargetFunction(CONFIG.combat.retarget.period, () => Retarget(inst));
  combat.SetKeepTargetFunction((_, target) => target !== undefined && clockwork_common.KeepTarget(inst, target));

  // Lua 130
  addComponent(inst, 'follower', Follower<PrefabInstance>, (leader, distance) => inst.IsNear(leader, distance));

  // Lua 132-133
  const health = addComponent(inst, 'health', Health, undefined);
  health.SetMaxHealth(CONFIG.health);

  // Lua 135-136
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'knownlocations', KnownLocations);

  // Lua 138-141
  const locomotor = addComponent(inst, 'locomotor', LocoMotor);
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.locomotor.walkspeed);
  // boat hopping setup
  locomotor.SetAllowPlatformHopping(CONFIG.locomotor.allowPlatformHopping);

  // Lua 144-146
  addComponent(inst, 'embarker', Embarker, WORLD_SCALE);
  addComponent(inst, 'drownable', Drownable);
  addComponent(inst, 'lootdropper', LootDropper);

  // Lua 147-150
  const sleeper = addComponent(inst, 'sleeper', Sleeper, () => inst.random(), WORLD_SCALE);
  sleeper.SetWakeTest(() => clockwork_common.ShouldWake(inst));
  sleeper.SetSleepTest(() => clockwork_common.ShouldSleep(inst));
  sleeper.SetResistance(CONFIG.sleeper.resistance);

  // Lua 152-154
  MakeMediumBurnableCharacter(inst, CONFIG.burnable.fxSymbol);
  MakeMediumFreezableCharacter(inst, CONFIG.freezable.shatterSymbol);
  MakeHauntablePanic(inst);

  // Lua 156-157
  inst.SetStateGraph(entity => KnightStateGraph(entity));
  inst.SetBrain(entity => new KnightBrain(entity));

  // Lua 159-160
  inst.ListenForEvent('attacked', (_, data) => clockwork_common.OnAttacked(inst, data));
  inst.ListenForEvent('newcombattarget', (_, data) => clockwork_common.OnNewCombatTarget(inst, data));

  // Lua 162-164
  master_postinit(inst);
  // acidinfusible.lua SpawnFX's SpawnChild("acidsmoke_fx").
  inst.components.acidinfusible?.SetFXSpawner(() => spawnAcidSmokeFx(inst, sprites));

  // health.lua SetVal: a dead knight erodes away after two seconds.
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
  return inst;
}

/** Lua 86-173: MakeKnight(name, common_postinit, master_postinit, _assets). */
function MakeKnight(
  kind: KnightKind,
  assets: PrefabEntityDefinition<KnightInstance>['assets'],
): PrefabEntityDefinition<KnightInstance> {
  return {
    fn: (position, sprites) => fn(kind, position, sprites),
    assets,
    physics: {
      make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
      radius: CONFIG.physics.radius,
      followBody: true,
    },
  };
}

/** MakeKnight("knight", ...) and MakeKnight("knight_nightmare", ...), Lua 632-633. */
export function knightPrefabs(): Record<
  typeof KNIGHT_ID | typeof KNIGHT_NIGHTMARE_ID,
  PrefabEntityDefinition<KnightInstance>
> {
  return {
    [KNIGHT_ID]: MakeKnight(
      {
        name: KNIGHT_ID,
        common_postinit: normal_common_postinit,
        master_postinit: normal_master_postinit,
      },
      KNIGHT_ART,
    ),
    [KNIGHT_NIGHTMARE_ID]: MakeKnight(
      {
        name: KNIGHT_NIGHTMARE_ID,
        common_postinit: nightmare_common_postinit,
        master_postinit: nightmare_master_postinit,
      },
      KNIGHT_NIGHTMARE_ART,
    ),
  };
}

export const knightRegistration = {
  create: knightPrefabs,
  families: { knights: definePrefabIds([KNIGHT_ID, KNIGHT_NIGHTMARE_ID], true) },
};
