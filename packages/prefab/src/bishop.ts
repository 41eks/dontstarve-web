import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import { MathUtils, Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { BishopBrain } from '../../brains/src/bishopbrain';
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
import { UpdateLooper } from '../../componets/src/updatelooper';
import { BishopStateGraph, type BishopStateGraph as BishopGraph } from '../../stategraphs/src/SGbishop';
import { FRAMES } from '../../stategraphs/src/stategraph';
import {
  BISHOP_CHARGE2_FX_BASE_ID,
  BISHOP_CHARGE2_FX_ID,
  bishopChargePrefabs,
  type BishopCharge2FxInstance,
} from './bishop_charge';
import { spawnAcidSmokeFx } from './acidsmoke_fx';
import * as clockwork_common from './clockwork_common';
import { ClockworkInstance } from './clockwork_common';
import { addComponent } from './components';
import { GetSymbolPosition } from './follower';
import { BISHOP_CONFIG as CONFIG } from './generated/bishop.schema';
import { BISHOP_NIGHTMARE_CONFIG as NIGHTMARE } from './generated/bishop_nightmare.schema';
import type * as Lua from './generated/bishop.schema';
import { spawnLightEntity, type LightEntity, type PrefabLocalLight } from './localLight';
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
import { SpawnPrefab } from './SpawnPrefab';

/**
 * prefabs/bishop.lua: MakeBishop with the normal and the nightmare postinits, and bishop_targeting_fx. Not ported: the
 * ruinsrespawners of bishop_nightmare (onruinsrespawn, Lua 336-340).
 */
export const BISHOP_ID = CONFIG.prefab;
export const BISHOP_NIGHTMARE_ID = NIGHTMARE.prefab;
export const BISHOP_TARGETING_FX_ID = 'bishop_targeting_fx';
/** CreateShotSegFx's entity, which has no prefab name in Lua; it is neither saved nor spawned by c_spawn. */
export const BISHOP_SHOT_FX_ID = 'bishop_shotfx';

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
/** Each clip's anim.bin frame rate: its frames over its seconds. */
const FRAME_RATES = new Map<string, number>(
  Object.values(CONFIG.clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]]),
);

/** Lua 4-13, and frozen.zip for the frozen states' swap_frozen symbol. */
export const BISHOP_ART = {
  animationArchive: CONFIG.animationArchive,
  buildArchives: [CONFIG.buildArchive, 'frozen.zip'],
  bank: CONFIG.bank,
};
export const BISHOP_NIGHTMARE_ART = { ...BISHOP_ART, buildArchives: [NIGHTMARE.buildArchive, 'frozen.zip'] };

// Lua 42-47
SetSharedLootTable(BISHOP_ID, CONFIG.lootTable);
SetSharedLootTable(NIGHTMARE.loot.table, NIGHTMARE.loot.entries);

/** CreateShotSegFx's inst: a segment of the beam, with the random numbers it keeps while it is drawn. */
export class BishopShotFx extends PrefabInstance {
  readonly rnds = new Map<'y' | number, number>();
}

/** reticulefn's inst. */
export class BishopTargetingFx extends PrefabInstance {
  /** net_float bishop_targeting_fx.dist, in world units. */
  dist = 0;
  lighttail?: LightEntity;
  SetDistFromBishop!: Lua.SetDistFromBishop;
  KillFx!: Lua.KillFx;
}

/** bishop.lua's inst: the fields fn keeps on it, and the engine's AnimState clock its stategraph waits on. */
export class BishopInstance extends ClockworkInstance {
  declare readonly components: ClockworkInstance['components'] & {
    updatelooper: UpdateLooper;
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
  declare sg: BishopGraph;
  declare brain: BishopBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  erosion!: ErodeAway;
  /** Where spawn_electrocute_fx would draw and how large; the electrocute fx is not ported. */
  override_combat_fx_size?: string;
  override_combat_fx_height?: string;
  soundpath: typeof CONFIG.soundPath | typeof NIGHTMARE.soundpath = CONFIG.soundPath;
  effortsound: typeof CONFIG.effortSound | typeof NIGHTMARE.effortsound = CONFIG.effortSound;
  /** net_float shotx and shotz, in world units, and net_bool showshot. */
  shotx = 0;
  shotz = 0;
  showshot = false;
  readonly _fx: BishopShotFx[] = [];
  targetingfx?: BishopTargetingFx;
  StartShotFx!: Lua.StartShotFx;
  /** SpawnPrefab("bishop_targeting_fx") and SpawnPrefab("bishop_charge2_fx") at the point SGbishop.lua then sets. */
  SpawnTargetingFx!: (position: ReadonlyVector3) => BishopTargetingFx;
  SpawnChargeFx!: (position: ReadonlyVector3) => BishopCharge2FxInstance;
  CreateShotSegFx!: Lua.CreateShotSegFx;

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

// Lua 55-57
const Retarget: Lua.Retarget = luaFunction('Retarget', (inst: BishopInstance) =>
  clockwork_common.Retarget(inst, CONFIG.combat.retarget.dist),
);

// Lua 59-66
const GetSavedRnd: Lua.GetSavedRnd = luaFunction('GetSavedRnd', (inst: BishopShotFx, id: 'y' | number): number => {
  let rnd = inst.rnds.get(id);
  if (rnd === undefined) {
    rnd = Math.random();
    inst.rnds.set(id, rnd);
  }
  return rnd;
});

/**
 * Lua 68-91, up to what `frame` and `scale` decide. SetBank / SetBuild are the definition's assets.
 */
function MakeShotSegFx(): BishopShotFx {
  const inst = new BishopShotFx(BISHOP_SHOT_FX_ID, new SpriteState({ name: CONFIG.shotFx.clip, billboard: true }));
  inst.addTag('FX');
  inst.addTag('NOCLICK');
  inst.persists = false;
  inst.AnimState.PlayAnimation(CONFIG.shotFx.clip, true);
  // Lua 84
  inst.sprite.setAnimState(inst.AnimState.json);
  inst.AnimState.SetBloomEffectHandle();
  inst.sprite.setLightOverride(CONFIG.shotFx.lightOverride);
  return inst;
}

// Lua 85-86: the scale mirrored at random on each axis, and the frame.
const CreateShotSegFx = (inst: BishopShotFx, frame: number, scale: number): BishopShotFx => {
  inst.AnimState.SetScale(Math.random() < 0.5 ? -scale : scale, Math.random() < 0.5 ? -scale : scale);
  inst.sprite.setFrame(frame);
  return inst;
};

// Lua 93-98
const DoClearShotFx: Lua.DoClearShotFx = luaFunction('DoClearShotFx', (inst: BishopInstance): void => {
  for (const fx of inst._fx) {
    fx.remove();
  }
  inst._fx.length = 0;
});

/** Lua 110: the length of beam each segment covers. */
const SHOT_SEGMENT = dstUnitsToWorld(1.3);
const marker = new Vector3();

// Lua 100-162
const UpdateShotFx: Lua.UpdateShotFx = luaFunction('UpdateShotFx', (inst: BishopInstance): void => {
  if (inst.AnimState.IsCurrentAnimation(CONFIG.clips.atk2_pst.name)) {
    const frame = inst.AnimState.GetCurrentAnimationFrame();
    if (frame < 5) {
      if (GetSymbolPosition(inst, CONFIG.shotFx.markerSymbol, marker)) {
        let { x, y, z } = marker;
        let dx = inst.shotx - x;
        let dy = -y;
        let dz = inst.shotz - z;
        const len = Math.sqrt(dx * dx + dz * dz);
        let num = Math.ceil(len / SHOT_SEGMENT) + 1; // add one for end point
        if (inst._fx.length < num) {
          const animnumframes = CONFIG.shotFx.frames;
          let frame = Math.floor(Math.random() * animnumframes);
          for (let i = inst._fx.length + 1; i <= num; i++) {
            const scale = i === 1 ? 1.5 + Math.random() * 0.2 : 0.85 + Math.random() * 0.3;
            inst._fx.push(inst.CreateShotSegFx(frame, scale));
            frame += 2 + Math.floor(Math.random() * 2);
            if (frame >= animnumframes) {
              frame -= animnumframes;
            }
          }
        } else if (inst._fx.length > num) {
          for (const fx of inst._fx.splice(num)) {
            fx.remove();
          }
        }
        num = num - 1; // we added one earlier for the end point
        dx = dx / num;
        dy = dy / num;
        dz = dz / num;
        num = num + 1;
        inst._fx.forEach((v, index) => {
          const i = index + 1;
          if (i === 1) {
            v.setPosition(x, y + dstUnitsToWorld(0.5), z);
          } else if (i < num) {
            v.setPosition(x, y + dstUnitsToWorld(GetSavedRnd(v, 'y')), z);
          } else {
            v.setPosition(x, y, z);
          }
          x += dx;
          y += dy;
          z += dz;
        });
        return;
      }
    } else if (frame < 9) {
      const alpha = frame === 5 ? 0.5 : frame === 7 ? 0.3 : 0.1;
      for (const v of inst._fx) {
        v.AnimState.SetMultColour(1, 1, 1, GetSavedRnd(v, frame) * alpha);
      }
      return;
    }
  }

  DoClearShotFx(inst);
  inst.components.updatelooper.RemovePostUpdateFn(UpdateShotFx);
});

// Lua 164-171
const OnShowShotDirty: Lua.OnShowShotDirty = luaFunction('OnShowShotDirty', (inst: BishopInstance): void => {
  DoClearShotFx(inst);
  if (inst.showshot) {
    inst.components.updatelooper.AddPostUpdateFn(UpdateShotFx);
  } else {
    inst.components.updatelooper.RemovePostUpdateFn(UpdateShotFx);
  }
});

// Lua 173-181
const StartShotFx: Lua.StartShotFx = luaFunction('StartShotFx', (inst: BishopInstance, pos: Vector3): void => {
  inst.shotx = pos.x;
  inst.shotz = pos.z;
  inst.showshot = true;

  OnShowShotDirty(inst);
});

// Lua 183-188
const OnRemoveEntity: Lua.OnRemoveEntity = luaFunction('OnRemoveEntity', (inst: BishopInstance): void => {
  if (inst.targetingfx) {
    inst.targetingfx.remove();
  }
  DoClearShotFx(inst);
});

// Lua 300-302. SetBuild is the definition's assets.
const normal_common_postinit: Lua.normal_common_postinit = luaFunction('normal_common_postinit', () => {});

// Lua 304-308
const normal_master_postinit: Lua.normal_master_postinit = luaFunction(
  'normal_master_postinit',
  (inst: BishopInstance): void => {
    inst.components.lootdropper.SetChanceLootTable(BISHOP_ID);

    clockwork_common.MakeHealthRegen(inst, CONFIG.regen);
  },
);

/** inst.Light's settings, with the radius in world units. */
const lightOf = (light: PrefabLocalLight): PrefabLocalLight => ({ ...light, radius: dstUnitsToWorld(light.radius) });
const LIGHT_TAIL = lightOf(CONFIG.targetingFx.lightTail);

/**
 * Lua 341-359. It draws nothing, so it is the light-only entity spawnLightEntity makes (FX and not persisted); its
 * parent's display lists its light.
 */
const CreateLightTail = luaFunction('CreateLightTail', (): LightEntity => {
  const light = spawnLightEntity('bishop_lighttail');
  light.instance.addTag('NOCLICK');
  light.instance.light.set(LIGHT_TAIL);
  return light;
});

// Lua 361-376
const OnDistFromBishopDirty: Lua.OnDistFromBishopDirty = luaFunction(
  'OnDistFromBishopDirty',
  (inst: BishopTargetingFx): void => {
    if (inst.dist > 0) {
      if (inst.lighttail === undefined) {
        inst.lighttail = CreateLightTail();
        inst.lighttail.setParent(inst);
      }
      const min = dstUnitsToWorld(3),
        max = dstUnitsToWorld(12);
      let x = 1 - MathUtils.clamp((inst.dist - min) / (max - min), 0, 1);
      x = 1 - x * x;
      x = 1 + x; // remap to [1, 2]
      inst.lighttail.instance.light.set({ ...LIGHT_TAIL, offset: [dstUnitsToWorld(-x), 0, 0] });
    } else if (inst.lighttail) {
      inst.lighttail.remove();
      inst.lighttail = undefined;
    }
  },
);

// Lua 378-385
const SetDistFromBishop: Lua.SetDistFromBishop = luaFunction(
  'SetDistFromBishop',
  (inst: BishopTargetingFx, dist: number): void => {
    if (dist !== inst.dist) {
      inst.dist = dist;

      OnDistFromBishopDirty(inst);
    }
  },
);

// Lua 387-392
const KillFx: Lua.KillFx = luaFunction('KillFx', (inst: BishopTargetingFx): void => {
  inst.SetDistFromBishop(inst, 0);
  inst.sprite.playOnce(CONFIG.clips.reticule_pst.name, () => inst.PushEvent('animover'));
  inst.ListenForEvent('animover', () => inst.remove());
  inst.OnEntitySleep = () => inst.remove();
});

/** LAYER_BACKGROUND always draws over LAYER_GROUND; SetSortOrder only orders it among background art. */
const RETICULE_MESH_ORDER = -0.5 + (CONFIG.targetingFx.sortOrder - 3) * 0.01;

/** Lua 394-438. SetBank / SetBuild are the definition's assets. */
const reticulefn: Lua.reticulefn = luaFunction('reticulefn', () => {
  const { targetingFx, clips } = CONFIG;
  const inst = new BishopTargetingFx(BISHOP_TARGETING_FX_ID, new SpriteState({ name: clips.reticule_pre.name }));

  inst.AnimState.PlayAnimation(clips.reticule_pre.name);
  // Lua 408
  inst.sprite.setAnimState(inst.AnimState.json);
  inst.AnimState.SetBloomEffectHandle();
  inst.sprite.setGround(0);
  inst.sprite.setMeshOrder(RETICULE_MESH_ORDER);
  inst.AnimState.SetMultColour(...targetingFx.multColour);

  inst.light.set(lightOf(targetingFx.light));

  inst.addTag('FX');
  inst.addTag('NOCLICK');

  inst.AnimState.PushAnimation(clips.reticule_loop.name, true);

  inst.persists = false;
  inst.SetDistFromBishop = SetDistFromBishop;
  inst.KillFx = KillFx;
  // entity:SetParent: the light tail goes with the reticule.
  inst.onRemove(() => inst.lighttail?.remove());

  return inst;
});

// Lua 315-320. SetBuild is the definition's assets.
const nightmare_common_postinit: Lua.nightmare_common_postinit = luaFunction(
  'nightmare_common_postinit',
  (inst: BishopInstance): void => {
    inst.addTag('cavedweller');
    inst.addTag('shadow_aligned');
  },
);

// Lua 322-332. Not ported (Lua 323): inst.kind, which nothing reads.
const nightmare_master_postinit: Lua.nightmare_master_postinit = luaFunction(
  'nightmare_master_postinit',
  (inst: BishopInstance): void => {
    inst.soundpath = NIGHTMARE.soundpath;
    inst.effortsound = NIGHTMARE.effortsound;

    const acidinfusible = addComponent(inst, 'acidinfusible', AcidInfusible);
    acidinfusible.SetFXLevel(NIGHTMARE.acidinfusible.fxLevel);
    acidinfusible.SetMultipliers(NIGHTMARE.acidinfusible.multipliers);

    inst.components.lootdropper.SetChanceLootTable(NIGHTMARE.loot.table);
  },
);

/** What MakeBishop's callers pass it. */
interface BishopKind {
  name: typeof BISHOP_ID | typeof BISHOP_NIGHTMARE_ID;
  common_postinit(inst: BishopInstance): void;
  master_postinit(inst: BishopInstance): void;
}

/** Lua 144-241: MakeBishop's fn on the master sim, in its order. */
function fn(
  { name, common_postinit, master_postinit }: BishopKind,
  position: ReadonlyVector3,
  sprites: SpriteResources,
): BishopInstance {
  const inst = new BishopInstance(name, new SpriteState({ name: CONFIG.clips.idle_loop.name, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({});
  inst.world = CreateBrainWorld();

  inst.SpawnTargetingFx = at => SpawnPrefab(BISHOP_TARGETING_FX_ID, at) as BishopTargetingFx;
  inst.SpawnChargeFx = at => SpawnPrefab(BISHOP_CHARGE2_FX_ID, at) as BishopCharge2FxInstance;
  inst.CreateShotSegFx = luaFunction('CreateShotSegFx', (frame: number, scale: number) =>
    CreateShotSegFx(SpawnPrefab(BISHOP_SHOT_FX_ID, inst.getPosition()) as BishopShotFx, frame, scale),
  );

  // Lua 194-204. MakeCharacterPhysics (Lua 200) is the definition's physics and SetBank its assets.
  inst.AddSoundEmitter();
  // Lua 197, 202
  inst.AddDynamicShadow().SetSize(1.5, 0.75);
  inst.SetFourFaced();
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, event => inst.PushEvent(event), FRAME_RATES);
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());

  // Lua 207-209
  inst.AnimState.SetSymbolBloom(CONFIG.symbolBloom);
  for (const [symbol, light] of Object.entries(CONFIG.symbolLightOverride)) {
    inst.AnimState.SetSymbolLightOverride(symbol, light);
  }

  // Lua 211-214
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 220-221
  addComponent(inst, 'updatelooper', UpdateLooper);

  // Lua 223-225
  common_postinit(inst);

  // Not ported (Lua 229-233, 235, 238): the client's showshotdirty listener, scrapbook_damage and kind, which nothing
  // reads.
  inst.override_combat_fx_size = CONFIG.combatFxSize;

  // Lua 242-249
  const combat = addComponent(inst, 'combat', Combat);
  combat.hiteffectsymbol = CONFIG.combat.hitEffectSymbol;
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  combat.SetDefaultDamage(CONFIG.combat.damage);
  combat.SetRetargetFunction(CONFIG.combat.retarget.period, () => Retarget(inst));
  combat.SetKeepTargetFunction((_, target) => target !== undefined && clockwork_common.KeepTarget(inst, target));
  combat.SetRange(dstUnitsToWorld(CONFIG.combat.range));

  // Lua 251
  addComponent(inst, 'follower', Follower<PrefabInstance>, (leader, distance) => inst.IsNear(leader, distance));

  // Lua 253-254
  const health = addComponent(inst, 'health', Health, undefined);
  health.SetMaxHealth(CONFIG.health);

  // Lua 256-257
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'knownlocations', KnownLocations);

  // Lua 259-262
  const locomotor = addComponent(inst, 'locomotor', LocoMotor);
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.locomotor.walkspeed);
  // boat hopping setup
  locomotor.SetAllowPlatformHopping(CONFIG.locomotor.allowPlatformHopping);

  // Lua 264-266
  addComponent(inst, 'embarker', Embarker, WORLD_SCALE);
  addComponent(inst, 'drownable', Drownable);
  addComponent(inst, 'lootdropper', LootDropper);

  // Lua 268-271
  const sleeper = addComponent(inst, 'sleeper', Sleeper, () => inst.random(), WORLD_SCALE);
  sleeper.SetWakeTest(() => clockwork_common.ShouldWake(inst));
  sleeper.SetSleepTest(() => clockwork_common.ShouldSleep(inst));
  sleeper.SetResistance(CONFIG.sleeper.resistance);

  // Lua 273-275
  MakeMediumBurnableCharacter(inst, CONFIG.burnable.fxSymbol);
  MakeMediumFreezableCharacter(inst, CONFIG.freezable.shatterSymbol);
  MakeHauntablePanic(inst);

  // Lua 277-278
  inst.SetStateGraph(entity => BishopStateGraph(entity));
  inst.SetBrain(entity => new BishopBrain(entity));

  // Lua 280-281
  inst.ListenForEvent('attacked', (_, data) => clockwork_common.OnAttacked(inst, data));
  inst.ListenForEvent('newcombattarget', (_, data) => clockwork_common.OnNewCombatTarget(inst, data));

  // Lua 283-284
  clockwork_common.InitHomePosition(inst);
  clockwork_common.MakeBefriendable(inst);

  // Lua 286-287
  inst.StartShotFx = StartShotFx;
  inst.OnRemoveEntity = OnRemoveEntity;

  // Lua 289-291
  master_postinit(inst);
  // acidinfusible.lua SpawnFX's SpawnChild("acidsmoke_fx").
  inst.components.acidinfusible?.SetFXSpawner(() => spawnAcidSmokeFx(inst, sprites));

  // health.lua SetVal: a dead bishop erodes away after two seconds.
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

/** Lua 190-299: MakeBishop(name, common_postinit, master_postinit, _assets). */
function MakeBishop(
  kind: BishopKind,
  assets: PrefabEntityDefinition<BishopInstance>['assets'],
): PrefabEntityDefinition<BishopInstance> {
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

/** MakeBishop for bishop and bishop_nightmare and bishop_targeting_fx, Lua 442-445, the beam's segments and bishop_charge.lua's hit. */
export function bishopPrefabs(): Record<
  typeof BISHOP_ID | typeof BISHOP_NIGHTMARE_ID,
  PrefabEntityDefinition<BishopInstance>
> &
  Record<typeof BISHOP_TARGETING_FX_ID, PrefabEntityDefinition<BishopTargetingFx>> &
  Record<typeof BISHOP_SHOT_FX_ID, PrefabEntityDefinition<BishopShotFx>> &
  Record<typeof BISHOP_CHARGE2_FX_ID, PrefabEntityDefinition<BishopCharge2FxInstance>> &
  Record<typeof BISHOP_CHARGE2_FX_BASE_ID, PrefabEntityDefinition<PrefabInstance>> {
  const { shotFx, targetingFx } = CONFIG;
  return {
    [BISHOP_ID]: MakeBishop(
      {
        name: BISHOP_ID,
        common_postinit: normal_common_postinit,
        master_postinit: normal_master_postinit,
      },
      BISHOP_ART,
    ),
    [BISHOP_NIGHTMARE_ID]: MakeBishop(
      {
        name: BISHOP_NIGHTMARE_ID,
        common_postinit: nightmare_common_postinit,
        master_postinit: nightmare_master_postinit,
      },
      BISHOP_NIGHTMARE_ART,
    ),
    [BISHOP_TARGETING_FX_ID]: {
      fn: reticulefn,
      assets: { animationArchive: targetingFx.archive, buildArchives: [targetingFx.archive], bank: targetingFx.bank },
      // SetMultColour's alpha.
      assetOptions: { colour: [1, 1, 1], opacity: 1 },
      targetable: false,
    },
    [BISHOP_SHOT_FX_ID]: {
      fn: MakeShotSegFx,
      assets: { animationArchive: shotFx.archive, buildArchives: [shotFx.archive], bank: shotFx.bank },
      // UpdateShotFx fades each segment with its own alpha.
      assetOptions: { colour: [1, 1, 1], opacity: 1 },
      targetable: false,
      alwaysActive: true,
    },
    ...bishopChargePrefabs(),
  };
}

export const bishopRegistration = {
  create: bishopPrefabs,
  families: { bishops: definePrefabIds([BISHOP_ID, BISHOP_NIGHTMARE_ID], true) },
};
