import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { Shadow_LeechBrain } from '../../brains/src/shadow_leechbrain';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { EntityTracker } from '../../componets/src/entitytracker';
import { Health } from '../../componets/src/health';
import { LocoMotor, type LocoMotorPathfinder } from '../../componets/src/locomotor';
import { LootDropper, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { COLLISION } from '../../componets/src/physicsState';
import { SanityAura } from '../../componets/src/sanityaura';
import { TransparentOnSanity, type TransparentOnSanityPlayer } from '../../componets/src/transparentonsanity';
import { ShadowLeechStateGraph, type ShadowLeechGraph } from '../../stategraphs/src/SGshadow_leech';
import { addComponent } from './components';
import { SHADOW_LEECH_CONFIG as CONFIG } from './generated/shadow_leech.schema';
import type * as Lua from './generated/shadow_leech.schema';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEmitter } from './soundEmitter';
import { MakeCharacterPhysics } from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import { DEGREES } from '../../behaviours/src/simutil';
import { LuaMath } from './util';

/**
 * prefabs/shadow_leech.lua. The daywalker that spawns, tracks and flings the leeches (prefabs/daywalker.lua) is not
 * ported: StartTrackingLeech, AttachLeech and OnAttachmentInterrupted are its fields, which only a daywalker has.
 * Without one the leech runs no jump and wanders.
 */
export const SHADOW_LEECH_ID = CONFIG.prefab;

/** TheWorld, ThePlayer and SpawnPrefab as shadow_leech.lua, its stategraph and its brain reach them. */
export interface ShadowLeechWorld {
  pathfinder?: LocoMotorPathfinder;
  /** ThePlayer, whose sanity transparentonsanity fades the leech by. */
  getPlayer(): TransparentOnSanityPlayer | undefined;
  /** TheWorld.Map:IsPassableAtPoint, for the hit state's teleport and the brain's Wander. */
  isPassableAtPoint(position: Vector3): boolean;
  /** lootdropper:SpawnLootPrefab. */
  spawnLoot: LootSpawn;
}

/**
 * The daywalker as shadow_leech.lua and SGshadow_leech.lua call it: daywalker.lua's inst.StartTrackingLeech,
 * inst.AttachLeech and inst.OnAttachmentInterrupted (Lua 1283-1286), called as daywalker:X(leech).
 */
export interface ShadowLeechDaywalker extends PrefabInstance {
  StartTrackingLeech?: (inst: ShadowLeechDaywalker, leech: ShadowLeechInstance) => void;
  AttachLeech?: (inst: ShadowLeechDaywalker, leech: ShadowLeechInstance, noreact?: boolean) => void;
  OnAttachmentInterrupted?: (inst: ShadowLeechDaywalker, leech: ShadowLeechInstance) => void;
}

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
/** Each clip's anim.bin frame rate: its frames over its seconds. */
const FRAME_RATES = new Map<string, number>(
  Object.values(CONFIG.clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]]),
);

/** Lua 1-4: one archive holds the bank and the build. transparentonsanity.lua 25: AnimState:UsePointFiltering(true). */
export const SHADOW_LEECH_ART = {
  animationArchive: CONFIG.archive,
  buildArchives: [CONFIG.build],
  bank: CONFIG.bank,
  pointFiltering: true,
};

/** shadow_leech.lua's inst: the fields fn keeps on it, and the engine's AnimState clock its stategraph waits on. */
export class ShadowLeechInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    transparentonsanity: TransparentOnSanity;
    entitytracker: EntityTracker<ShadowLeechDaywalker>;
    sanityaura: SanityAura;
    health: Health;
    combat: Combat;
    lootdropper: LootDropper;
    locomotor: LocoMotor;
  };
  declare sg: ShadowLeechGraph;
  declare brain: Shadow_LeechBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  /** TheWorld.Map:IsPassableAtPoint. */
  isPassableAtPoint!: (position: Vector3) => boolean;
  // Lua 124-127
  ToggleBrain!: Lua.ToggleBrain;
  OnSpawnFor!: Lua.OnSpawnFor;
  OnFlungFrom!: Lua.OnFlungFrom;

  // conventions-allow instance-method: GetTime(), read by the brain and its behaviours.
  getTime(): number {
    return GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain's Wander.
  random(): number {
    return LuaMath.random();
  }

  // conventions-allow instance-method: Transform:SetSixFaced draws the heading with six facings (Lua 73).
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

// Lua 13
const LOOT = CONFIG.loot;

// Lua 15-19
export const CalcSanityAura: Lua.CalcSanityAura = luaFunction(
  'CalcSanityAura',
  (_inst, observer: { readonly components: { readonly sanity?: { IsCrazy(): boolean } } }) =>
    observer.components.sanity!.IsCrazy() ? CONFIG.sanityAuraCrazy : 0,
);

// Lua 21-23
export const ToggleBrain: Lua.ToggleBrain = luaFunction('ToggleBrain', (inst: ShadowLeechInstance, enable) => {
  inst.SetBrain(enable ? entity => new Shadow_LeechBrain(entity) : undefined);
});

// Lua 25-30
export const StartTrackingDaywalker: Lua.StartTrackingDaywalker = luaFunction(
  'StartTrackingDaywalker',
  (inst: ShadowLeechInstance, daywalker: ShadowLeechDaywalker) => {
    inst.components.entitytracker.TrackEntity('daywalker', daywalker);
    if (daywalker.StartTrackingLeech !== undefined) {
      daywalker.StartTrackingLeech(daywalker, inst);
    }
  },
);

// Lua 32-36
export const OnSpawnFor: Lua.OnSpawnFor = luaFunction(
  'OnSpawnFor',
  (inst: ShadowLeechInstance, daywalker: ShadowLeechDaywalker, delay) => {
    StartTrackingDaywalker(inst, daywalker);
    inst.ForceFacePoint(daywalker.getPosition());
    inst.sg.goToState('spawn_delay', delay);
  },
);

// Lua 38-48
export const OnFlungFrom: Lua.OnFlungFrom = luaFunction(
  'OnFlungFrom',
  (inst: ShadowLeechInstance, daywalker, speedmult, randomdir) => {
    inst.Follower?.StopFollowing();

    const { x, y, z } = daywalker.getPosition();
    let rot = randomdir ? LuaMath.random() * 360 : daywalker.rotation + LuaMath.random() * 10 - 5;
    inst.setRotation(rot + 180); //flung backwards
    rot = rot * DEGREES;
    speedmult = speedmult ?? 1;
    const offset = dstUnitsToWorld(speedmult);
    inst.setPosition(x + Math.cos(rot) * offset, y, z - Math.sin(rot) * offset);
    inst.physics.Teleport();
    inst.sg.goToState('flung', speedmult);
  },
);

// Lua 50-55
export const OnLoadPostPass: Lua.OnLoadPostPass = luaFunction('OnLoadPostPass', (inst: ShadowLeechInstance) => {
  const daywalker = inst.components.entitytracker.GetEntity('daywalker');
  if (daywalker !== undefined && daywalker.StartTrackingLeech !== undefined) {
    daywalker.StartTrackingLeech(daywalker, inst);
  }
});

/**
 * Lua 57-130: fn on the master sim, in its order. MakeCharacterPhysics and the SANITY collision (Lua 66-71) are the
 * definition's physics, and SetBank / SetBuild (Lua 83-84) its assets.
 */
function fn(world: ShadowLeechWorld, position: ReadonlyVector3, sprites: SpriteResources): ShadowLeechInstance {
  const inst = new ShadowLeechInstance(SHADOW_LEECH_ID, new SpriteState({ name: CONFIG.initialClip, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.isPassableAtPoint = world.isPassableAtPoint;
  inst.world = CreateBrainWorld(inst, world);

  // Lua 62-63. Lua 60-61 (Transform, AnimState) are the instance's own, and Lua 64 (Network) has no single-player form.
  inst.AddSoundEmitter();
  inst.AddFollower();

  // Lua 73: Transform:SetSixFaced is setRotation's six facings.
  inst.setRotation(0);

  // Lua 75-81
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 83-86
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.initialClip, CONFIG.loop);
  inst.AnimState.SetMultColour(...CONFIG.multColour);

  // Lua 88-94: not TheNet:IsDedicated(). this is purely view related: ThePlayer is the one player of this world.
  const transparentonsanity = addComponent(inst, 'transparentonsanity', TransparentOnSanity, world.getPlayer);
  transparentonsanity.most_alpha = CONFIG.transparentOnSanity.mostAlpha;
  transparentonsanity.osc_amp = CONFIG.transparentOnSanity.oscAmp;
  transparentonsanity.ForceUpdate();

  // Lua 102
  addComponent(inst, 'entitytracker', EntityTracker<ShadowLeechDaywalker>);

  // Lua 104-105
  addComponent(inst, 'sanityaura', SanityAura).aurafn = CalcSanityAura as (inst: unknown, observer: unknown) => number;

  // Lua 107-109
  const health = addComponent(inst, 'health', Health, undefined);
  health.SetMaxHealth(CONFIG.health.max);
  health.nofadeout = CONFIG.health.nofadeout;

  // Lua 111
  addComponent(inst, 'combat', Combat);

  // Lua 113-114
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetLoot(LOOT);

  // Lua 116-119. The TS locomotor takes pathcaps (Lua 119) as it is made.
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    pathfinder: world.pathfinder,
    pathcaps: CONFIG.locomotor.pathcaps,
  });
  locomotor.runspeed = dstUnitsToWorld(CONFIG.locomotor.runspeed);
  locomotor.SetTriggersCreep(CONFIG.locomotor.triggersCreep);

  // Lua 121-122
  inst.SetStateGraph(entity => ShadowLeechStateGraph(entity));
  inst.SetBrain(entity => new Shadow_LeechBrain(entity));

  // Lua 124-127
  inst.ToggleBrain = ToggleBrain;
  inst.OnSpawnFor = OnSpawnFor;
  inst.OnFlungFrom = OnFlungFrom;
  inst.OnLoadPostPass = OnLoadPostPass;

  // The engine's AnimState pauses while the entity sleeps.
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

/** Prefab("shadow_leech", fn, assets, prefabs), Lua 132. */
export function shadowLeechPrefabs(
  world: ShadowLeechWorld,
): Record<typeof SHADOW_LEECH_ID, PrefabEntityDefinition<ShadowLeechInstance>> {
  return {
    [SHADOW_LEECH_ID]: {
      fn: (position, sprites) => fn(world, position, sprites),
      assets: SHADOW_LEECH_ART,
      // SetMultColour and transparentonsanity tint and fade each leech on its own.
      assetOptions: { colour: [1, 1, 1], opacity: 1 },
      physics: {
        // Lua 66-71
        make: (inst, radius) => {
          MakeCharacterPhysics(inst, CONFIG.physics.mass, radius);
          inst.physics.SetCollisionGroup(COLLISION.SANITY);
          inst.physics.SetCollisionMask(COLLISION.SANITY, COLLISION.WORLD);
        },
        radius: CONFIG.physics.radius,
        followBody: true,
      },
      // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
  };
}

export const shadowLeechRegistration = {
  create: shadowLeechPrefabs,
  families: { shadowLeeches: definePrefabIds([SHADOW_LEECH_ID], true) },
};
