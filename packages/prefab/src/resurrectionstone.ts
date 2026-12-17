import { SpriteState } from '@dontstarve-web/display';
import type { TileStateQuery } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import { addComponent, removeComponent } from './components';
import { Cooldown } from '../../componets/src/cooldown';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable, HAUNT_INSTANT_REZ } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { COLLISION } from '../../componets/src/physicsState';
import { RESURRECTIONSTONE_CONFIG as CONFIG } from './generated/resurrectionstone.schema';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { groundLootSpawner } from './groundPrefab';
import { MakeObstaclePhysics } from './standardcomponents';
import type { EntityPersistData } from './saveRecord';
import type { WorldEventEmitter } from './worldContext';

export const RESURRECTIONSTONE_ID = CONFIG.prefab;
const { clips } = CONFIG;
const COOLDOWN = CONFIG.cooldown.duration;
const TIMEOUT = 10;
const CHANGED_CANT_TAGS = ['FX', 'NOCLICK', 'DECOR', 'INLIMBO', 'playerghost', 'ghost', 'flying'];

/** What the scene injects into the touch stone. */
export interface ResurrectionStoneWorld {
  scheduler: GameTimeScheduler;
  tickingarea?: TileStateQuery;
  worldEvents?: Pick<WorldEventEmitter, 'emit'>;
  spawnGroundItem: import('./groundPrefab').SpawnGroundItem;
}

/** The haunter's touch-stone query, which only a player has. */
interface TouchStoneUser {
  CanUseTouchStone?(inst: ResurrectionStoneInstance): boolean;
}
function canUseTouchStone(haunter: unknown, inst: ResurrectionStoneInstance): boolean {
  const user = haunter as TouchStoneUser | undefined;
  return typeof user?.CanUseTouchStone === 'function' && user.CanUseTouchStone(inst);
}

/** prefabs/resurrectionstone.lua fn's inst fields. */
export class ResurrectionStoneInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    lootdropper: LootDropper;
    inspectable: Inspectable;
    hauntable?: Hauntable;
    cooldown: Cooldown;
  };
  world!: ResurrectionStoneWorld;
  /** inst._touchstoneid: the net smallbyte, a plain field here. */
  _touchstoneid = 0;
  /** inst._enablelights: the net bool the client light FX follows. */
  _enablelights = true;
  /** inst._task: the resurrection timeout. */
  _task?: EntityTask;
  GetTouchStoneID!: () => number;
  scrapbook_anim?: string;
}

let NEXT_ID = 1;
const USED_IDS: Record<number, boolean> = {};

/** prefabs/resurrectionstone.lua OnTimeout: a resurrection that never finished is repaired. */
function OnTimeout(inst: ResurrectionStoneInstance): void {
  inst._task = undefined;
  if (
    inst.sprite.currentAnimation === clips.resurrect.name ||
    inst.sprite.currentAnimation === clips.idle_broken.name
  ) {
    inst.AnimState.PlayAnimation(clips.repair.name);
    inst.AnimState.PushAnimation(clips.idle_activate.name, false);
    // Not ported: SoundEmitter:PlaySound("dontstarve/common/resurrectionstone_activate").
    inst._enablelights = true;
  }
}

/** prefabs/resurrectionstone.lua OnHaunt: a ghost starts the resurrection, the timeout repairs it. */
function OnHaunt(inst: ResurrectionStoneInstance, haunter: unknown): boolean {
  if (
    inst._task === undefined &&
    canUseTouchStone(haunter, inst) &&
    inst.sprite.currentAnimation === clips.idle_activate.name
  ) {
    inst.AnimState.PlayAnimation(clips.resurrect.name);
    inst.AnimState.PushAnimation(clips.idle_broken.name, false);
    // Not ported: SoundEmitter:PlaySound("dontstarve/common/resurrectionstone_break").
    inst._enablelights = false;
    inst._task = inst.DoTaskInTime(TIMEOUT, () => OnTimeout(inst));
    return true;
  }
  return false;
}

/** prefabs/resurrectionstone.lua OnStartCharging: off, background layer and no character collision. */
function OnStartCharging(inst: ResurrectionStoneInstance): void {
  if (inst.sprite.currentAnimation !== clips.idle_off.name) {
    inst.AnimState.PlayAnimation(clips.idle_off.name, false);
    inst.sprite.setLayer('background');
    inst.sprite.setMeshOrder(3);
    inst._enablelights = false;
    inst.physics.SetCollisionGroup(COLLISION.OBSTACLES);
    inst.physics.ClearCollidesWith(COLLISION.CHARACTERS);
    if (inst.components.hauntable !== undefined) {
      removeComponent(inst, 'hauntable');
    }
  }
}

/** prefabs/resurrectionstone.lua HasPhysics. */
function HasPhysics(obj: PrefabInstance): boolean {
  return obj.physics !== undefined;
}

/** prefabs/resurrectionstone.lua OnCharged: something standing on the stone delays the charge. */
function OnCharged(inst: ResurrectionStoneInstance): void {
  if (inst.sprite.currentAnimation !== clips.idle_off.name) {
    return;
  }
  const occupied = inst.TheSim.FindEntities(inst.position, inst.getPhysicsRadius(0), undefined, CHANGED_CANT_TAGS).some(
    entity => entity !== inst && HasPhysics(entity),
  );
  if (occupied) {
    inst.components.cooldown.StartCharging(5 + Math.floor(Math.random() * 4));
    return;
  }
  inst.AnimState.PlayAnimation(clips.activate.name);
  inst.AnimState.PushAnimation(clips.idle_activate.name, false);
  inst.sprite.setLayer('world');
  inst.sprite.setMeshOrder(0);
  inst.physics.CollidesWith(COLLISION.CHARACTERS);
  // Not ported: SoundEmitter:PlaySound("dontstarve/common/resurrectionstone_activate").
  inst._enablelights = true;
}

/** prefabs/resurrectionstone.lua OnAnimOver: the charged idle gets its hauntable back. */
function OnAnimOver(inst: ResurrectionStoneInstance): void {
  if (inst.components.hauntable === undefined && inst.sprite.currentAnimation === clips.idle_activate.name) {
    const hauntable = addComponent(inst, 'hauntable', Hauntable, inst.world.scheduler);
    hauntable.SetHauntValue(CONFIG.hauntValue);
    hauntable.SetOnHauntFn((_inst, haunter) => OnHaunt(inst, haunter));
  }
}

/** A player the touch stone resurrects: it only receives the usedtouchstone event here. */
export interface TouchStoneGuy {
  PushEvent?(name: string, data?: unknown): void;
}

/** prefabs/resurrectionstone.lua OnActivateResurrection: lightning, loot, recharge and the player event. */
function OnActivateResurrection(inst: ResurrectionStoneInstance, guy?: TouchStoneGuy): void {
  if (inst._task !== undefined) {
    inst._task.Cancel();
    inst._task = undefined;
  }
  inst.world.worldEvents?.emit('ms_sendlightningstrike', new Vector3(inst.position.x, 0, inst.position.z));
  // Not ported: SoundEmitter:PlaySound("dontstarve/common/resurrectionstone_break").
  inst.components.lootdropper.DropLoot();
  inst.components.cooldown.StartCharging();
  guy?.PushEvent?.('usedtouchstone', inst);
}

/** prefabs/resurrectionstone.lua SetTouchStoneID: ids are unique per world, 1..63. */
function SetTouchStoneID(inst: ResurrectionStoneInstance, id: number): void {
  if (id > 0) {
    // The source prints a duplicate warning; there is no console output here.
    inst._touchstoneid = id;
    USED_IDS[id] = true;
  }
}

/** prefabs/resurrectionstone.lua GetTouchStoneID. */
function GetTouchStoneID(inst: ResurrectionStoneInstance): number {
  return inst._touchstoneid;
}

/** prefabs/resurrectionstone.lua OnSave: the touch stone id. */
function OnSave(inst: ResurrectionStoneInstance, data: EntityPersistData): void {
  data.touchstoneid = inst._touchstoneid;
}

/** prefabs/resurrectionstone.lua OnLoad: a saved id is registered again. */
function OnLoad(inst: ResurrectionStoneInstance, data: EntityPersistData): void {
  if (data?.touchstoneid !== undefined) {
    SetTouchStoneID(inst, data.touchstoneid);
  }
}

/** prefabs/resurrectionstone.lua OnInit: allocate an id; the client light setup is not ported. */
function OnInit(inst: ResurrectionStoneInstance): void {
  if (inst._touchstoneid <= 0) {
    while (USED_IDS[NEXT_ID]) {
      NEXT_ID += 1;
    }
    if (NEXT_ID < 64) {
      SetTouchStoneID(inst, NEXT_ID);
      NEXT_ID += 1;
    }
    // The source prints "Too many touchstones!" when NEXT_ID reaches 64.
  }
  // Not ported (Lua 326-329): SetupLights for the client's ghost-vision light FX (player vision, net dirty event).
}

/** prefabs/resurrectionstone.lua fn. */
function fn(world: ResurrectionStoneWorld): ResurrectionStoneInstance {
  const inst = new ResurrectionStoneInstance(
    RESURRECTIONSTONE_ID,
    new SpriteState({ name: clips[CONFIG.initialClip].name, held: true }),
  );
  inst.world = world;
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  inst.addTag('resurrector');
  inst.addTag('antlion_sinkhole_blocker');
  inst._enablelights = true;
  inst.GetTouchStoneID = () => GetTouchStoneID(inst);
  inst.scrapbook_anim = CONFIG.scrapbookAnim;
  inst.DoTaskInTime(0, () => OnInit(inst));

  // The port builds the MasterSim instance only.
  const lootdropper = addComponent(inst, 'lootdropper', LootDropper, groundLootSpawner(world));
  lootdropper.SetLoot(CONFIG.loot);
  addComponent(inst, 'inspectable', Inspectable);
  // MakeHauntableLaunch's launch is not applied: the stone has no inventoryitem to launch. The haunt value and
  // callback are the same.
  const hauntable = addComponent(inst, 'hauntable', Hauntable, world.scheduler);
  hauntable.SetHauntValue(HAUNT_INSTANT_REZ);
  hauntable.SetOnHauntFn((_inst, haunter) => OnHaunt(inst, haunter));

  const cooldown = addComponent(inst, 'cooldown', Cooldown);
  cooldown.cooldown_duration = COOLDOWN;
  cooldown.onchargedfn = () => OnCharged(inst);
  cooldown.startchargingfn = () => OnStartCharging(inst);
  cooldown.charged = CONFIG.cooldown.charged;

  inst._task = undefined;
  inst.ListenForEvent('animover', () => OnAnimOver(inst));
  inst.ListenForEvent('activateresurrection', (_inst, guy) => OnActivateResurrection(inst, guy as TouchStoneGuy));
  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad;
  // Not ported (Lua 403): MakeRoseTarget_CreateFuel(inst).
  return inst;
}

/** The resurrectionstone Prefab resurrectionstone.lua returns. */
export function resurrectionStonePrefabs(
  world: ResurrectionStoneWorld,
): Readonly<Record<typeof RESURRECTIONSTONE_ID, PrefabEntityDefinition<ResurrectionStoneInstance>>> {
  return {
    [RESURRECTIONSTONE_ID]: {
      fn: () => fn(world),
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
      physics: {
        make: (inst, radius) => {
          const physics = MakeObstaclePhysics(inst, radius);
          physics.SetCollisionGroup(COLLISION.OBSTACLES);
          physics.SetCollisionMask(COLLISION.WORLD, COLLISION.ITEMS, COLLISION.CHARACTERS);
          return physics;
        },
        radius: 1,
      },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const resurrectionStoneRegistration = {
  create: resurrectionStonePrefabs,
  families: { resurrectionStones: definePrefabIds([RESURRECTIONSTONE_ID], true) },
};
