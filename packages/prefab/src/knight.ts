import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { KnightBrain } from '../../brains/src/knightbrain';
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
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import type { Propagator } from '../../componets/src/propagator';
import { Sleeper } from '../../componets/src/sleeper';
import { KnightStateGraph, type KnightStateGraph as KnightGraph } from '../../stategraphs/src/SGknight';
import { FRAMES } from '../../stategraphs/src/stategraph';
import * as clockwork_common from './clockwork_common';
import { ClockworkInstance } from './clockwork_common';
import { addComponent } from './components';
import { KNIGHT_CONFIG as CONFIG } from './generated/knight.schema';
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
import type { PrefabWorldContext } from './worldContext';

/**
 * prefabs/knight.lua: MakeKnight with the normal postinits. Not ported: knight_nightmare (nightmare_common_postinit,
 * nightmare_master_postinit, Lua 188-207), knight_yoth (HORSEMEN and the YOTH_* functions, Lua 209-619) and the ruinsrespawners
 * (onruinsrespawn, Lua 623-627).
 */
export const KNIGHT_ID = CONFIG.prefab;

/** TheWorld and SpawnPrefab as knight.lua, SGknight.lua and knightbrain.lua reach them. */
export type KnightWorld = Pick<PrefabWorldContext, 'physics' | 'pathfinder'> &
  Required<Pick<PrefabWorldContext, 'getWatchWorldContent' | 'player' | 'worldEvents'>> &
  Pick<PrefabWorldContext, 'fire'> & {
    fx: Pick<import('./world_fx').WorldFx, 'spawn' | 'shatter' | 'collapse'>;
    /** Map:IsPassableAtPoint, for the brain's RunAway. */
    isWalkable(position: Vector3): boolean;
    spawnLoot: LootSpawn;
  };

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

// Lua 59-63
SetSharedLootTable(KNIGHT_ID, CONFIG.lootTable);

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
    freezable: Freezable;
    hauntable: Hauntable;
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
  kind: typeof CONFIG.kind = CONFIG.kind;
  /** knightbrain.lua ShouldDodge's longer hit recovery while it runs from its target. */
  hit_recovery?: number;
  private facings: 4 | 6 = CONFIG.facings;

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

  // conventions-allow instance-method: Transform:SetRotation draws the heading with the current facings.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, this.facings);
  }

  // conventions-allow instance-method: Transform:SetFourFaced.
  SetFourFaced(): void {
    this.facings = 4;
    this.sprite.setFacingRotation(this.rotation, 4);
  }

  // conventions-allow instance-method: Transform:SetSixFaced.
  SetSixFaced(): void {
    this.facings = 6;
    this.sprite.setFacingRotation(this.rotation, 6);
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

/** Lua 87-167: MakeKnight's fn on the master sim, in its order. */
function fn(world: KnightWorld, position: ReadonlyVector3, sprites: { readonly archives: unknown }): KnightInstance {
  const inst = new KnightInstance(KNIGHT_ID, new SpriteState({ name: CONFIG.clips.idle_loop.name, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({
    getWatchWorldContent: world.getWatchWorldContent,
    fx: world.fx,
    fire: world.fire,
    player: world.player,
    worldEvents: world.worldEvents,
  });
  inst.world = CreateBrainWorld(inst, { isPassableAtPoint: world.isWalkable });

  // Lua 90-102. MakeCharacterPhysics (Lua 96-97) is the definition's physics and SetBank its assets.
  inst.AddSoundEmitter();
  // Lua 93, 99
  inst.AddDynamicShadow().SetSize(1.5, 0.75);
  inst.SetFourFaced();
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives as Parameters<SpriteState['setAnimState']>[1]);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());

  // Lua 104-107
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 109-111
  normal_common_postinit(inst);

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
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, { pathfinder: world.pathfinder });
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.locomotor.walkspeed);
  // boat hopping setup
  locomotor.SetAllowPlatformHopping(CONFIG.locomotor.allowPlatformHopping);

  // Lua 143, 145. Not ported (Lua 144): drownable.
  addComponent(inst, 'embarker', Embarker, WORLD_SCALE);
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);

  // Lua 147-150
  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, () => inst.random(), WORLD_SCALE);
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
  normal_master_postinit(inst);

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

/** MakeKnight("knight", ...), Lua 629. */
export function knightPrefabs(world: KnightWorld): Record<typeof KNIGHT_ID, PrefabEntityDefinition<KnightInstance>> {
  return {
    [KNIGHT_ID]: {
      fn: (position, sprites) => fn(world, position, sprites),
      assets: KNIGHT_ART,
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
        followBody: true,
      },
      // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
  };
}

export const knightRegistration = {
  create: knightPrefabs,
  families: { knights: definePrefabIds([KNIGHT_ID], true) },
};
