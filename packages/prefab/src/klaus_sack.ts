// Scaffold from prefabs/klaus_sack.lua.
import { SpriteState } from '@dontstarve-web/display';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { EntityTracker } from '../../componets/src/entitytracker';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Inspectable } from '../../componets/src/inspectable';
import { KlausSackLock } from '../../componets/src/klaussacklock';
import type { KlausSackLoot } from '../../componets/src/klaussackloot';
import { LootDropper, type LootSpawn } from '../../componets/src/lootdropper';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent, removeComponent } from './components';
import type * as Lua from './generated/klaus_sack.schema';
import { KLAUS_SACK_CONFIG as CONFIG } from './generated/klaus_sack.schema';
import { LaunchAt } from './physics';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { MakeHauntableWork, MakeSmallObstaclePhysics } from './standardcomponents';

export const KLAUS_SACK_ID = CONFIG.prefab;
const { clips } = CONFIG;

/** What the world injects into the sack. */
export interface KlausSackWorld {
  /** TheWorld.state.cycles. */
  cycles(): number;
  /** TheWorld.state.winterlength, in days. */
  winterlength(): number;
  /** TheWorld.components.klaussackloot. */
  readonly klaussackloot: Pick<KlausSackLoot, 'GetLoot'>;
  /** SpawnPrefab of an item nothing owns yet; undefined for an item that is not ported. */
  spawnItem(prefab: string): ItemEntity | undefined;
  /** SpawnPrefab of an item on the ground. */
  spawnLoot: LootSpawn;
}

declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    /** klaus.lua, at itself, with the key he drops; klaus is not ported. */
    dropkey: PrefabInstance;
  }
}

/** The inst klaus_sack.lua's fn returns. */
export class KlausSackInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    lootdropper: LootDropper;
    /** Gone once the sack is open. */
    klaussacklock?: KlausSackLock<KlausSackInstance>;
    entitytracker: EntityTracker<PrefabInstance>;
  };
  readonly world: KlausSackWorld;
  despawnday = 0;
  OnDropKey!: (klaus: PrefabInstance | undefined, key: PrefabInstance) => void;

  constructor(world: KlausSackWorld) {
    super(KLAUS_SACK_ID, new SpriteState({ name: clips[CONFIG.initialClip].name, held: true, billboard: true }));
    this.world = world;
  }
}

/** simutil.lua ErodeAway, for the sack that has been opened. */
function erodeAway(inst: KlausSackInstance): void {
  const erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
  );
  inst.onRemove(() => erosion.dispose());
  erosion.start();
}

/** Lua 34-50: `local function DropBundle`. */
const DropBundle: Lua.DropBundle = (inst, items) => {
  const { world } = inst;
  const spawned: ItemEntity[] = [];
  // Lua 35-42. A prefab that is not ported spawns nothing, and the bundle goes without it.
  for (const v of items) {
    const [prefab, stacksize] = typeof v === 'string' ? [v] : v;
    const item = world.spawnItem(prefab);
    if (item === undefined) {
      continue;
    }
    if (stacksize !== undefined) {
      item.components.stackable.SetStackSize(stacksize);
    }
    spawned.push(item);
  }
  // Only prefabs that are not ported: there is nothing to wrap, and an empty bundle could not be opened.
  if (spawned.length === 0) {
    return;
  }
  // Lua 44. Not ported: IsSpecialEventActive(SPECIAL_EVENTS.WINTERS_FEAST) and "gift"; neither is modelled.
  const bundle = world.spawnLoot(CONFIG.bundle.prefab, inst.getPosition()) as ItemEntity | undefined;
  // Lua 45: bundle.components.unwrappable:WrapItems(items)
  bundle?.components.unwrappable?.WrapItems(spawned);
  // Lua 46-48
  for (const v of spawned) {
    v.remove();
  }
  // Lua 49: inst.components.lootdropper:FlingItem(bundle)
  inst.components.lootdropper.FlingItem(bundle);
};

/** Lua 52-127: `local function onuseklauskey`. */
const onuseklauskey: Lua.onuseklauskey = (inst, key, doer) => {
  // Lua 53-54
  if (key.components.klaussackkey === undefined) {
    return [false];
  } else if (key.components.klaussackkey.truekey) {
    // Lua 56-60: klaus is already spawned
    if (inst.components.entitytracker.GetEntity('klaus') !== undefined) {
      return [false, 'KLAUS', false];
    }
    // Lua 62-64
    inst.AnimState.PlayAnimation(clips.open.name);
    for (const sound of CONFIG.sounds.open) {
      inst.SoundEmitter!.PlaySound(sound);
    }
    // Lua 66-68
    for (const items of inst.world.klaussackloot.GetLoot()) {
      DropBundle(inst, items);
    }
    // Lua 70-72
    inst.persists = false;
    inst.addTag('NOCLICK');
    inst.DoTaskInTime(CONFIG.erodeDelay, erodeAway);
    // Lua 74: inst:RemoveComponent("klaussacklock")
    removeComponent(inst, 'klaussacklock');
    // Lua 76
    return [true, undefined, true];
  } else {
    // Lua 78: LaunchAt(SpawnPrefab("boneshard"), inst, doer, .2, 1, 1)
    const { speedmult, startheight, startradius } = CONFIG.shard.launch;
    LaunchAt(
      inst.world.spawnLoot(CONFIG.shard.prefab, inst.getPosition()),
      inst,
      doer,
      speedmult,
      startheight,
      startradius,
    );
    // Lua 80-82
    inst.AnimState.PlayAnimation(clips.jiggle.name);
    inst.AnimState.PushAnimation(clips.idle.name, false);
    inst.SoundEmitter!.PlaySound(CONFIG.sounds.jiggle);
    // Not ported (Lua 84-124): the klaus prefab, which a sack without a tracked klaus or key spawns far from any player
    // (FindWalkableOffset 33, then 3), with klaus:SpawnDeer(); inst.OnDropKey then listens to his "dropkey".
    // Lua 125
    return [false, 'WRONGKEY', true];
  }
};

/** Lua 129-131: `local function OnSave`. */
const OnSave: Lua.OnSave = (inst, data) => {
  // Lua 130: data.despawnday = inst.despawnday
  data.despawnday = inst.despawnday;
};

/** Lua 133-137: `local function OnLoad`. */
const OnLoad: Lua.OnLoad = (inst, data) => {
  // Lua 134-136
  if (data !== undefined) {
    inst.despawnday = data.despawnday ?? 0;
  }
};

/** Lua 139-144: `local function OnLoadPostPass`. */
const OnLoadPostPass: Lua.OnLoadPostPass = inst => {
  // Lua 140: local klaus = inst.components.entitytracker:GetEntity("klaus")
  const klaus = inst.components.entitytracker.GetEntity('klaus');
  // Lua 141-143
  if (klaus !== undefined) {
    inst.ListenForEvent('dropkey', (source, key) => inst.OnDropKey(source, key), klaus);
  }
};

/** Lua 147-156: `local function OnDropKey`. */
const OnDropKey: Lua.OnDropKey = (inst, key, klaus) => {
  // Lua 148: local oldkey = inst.components.entitytracker:GetEntity("key")
  const oldkey = inst.components.entitytracker.GetEntity('key');
  // Lua 149
  if (oldkey !== undefined) {
    // Lua 150-152
    if (klaus === undefined) {
      return;
    }
    // Lua 153: inst.components.entitytracker:ForgetEntity("key")
    inst.components.entitytracker.ForgetEntity('key');
  }
  // Lua 155: inst.components.entitytracker:TrackEntity("key", key)
  inst.components.entitytracker.TrackEntity('key', key);
};

/** Lua 158-165: `local function validatesack`. */
const validatesack: Lua.validatesack = inst => {
  // Lua 159-162. Not ported (Lua 159): not IsSpecialEventActive(SPECIAL_EVENTS.WINTERS_FEAST); no event is modelled.
  if (
    inst.world.cycles() >= inst.despawnday &&
    inst.components.entitytracker.GetEntity('klaus') === undefined &&
    inst.components.entitytracker.GetEntity('key') === undefined
  ) {
    // Lua 163: inst:Remove()
    inst.remove();
  }
};

/** Lua 167-173: `local function OnInit`. */
const OnInit: Lua.OnInit = inst => {
  // Lua 168-169
  inst.OnEntityWake = validatesack;
  inst.OnEntitySleep = validatesack;
  // Lua 170-172
  if (inst.IsAsleep()) {
    validatesack(inst);
  }
};

/** Lua 175-231: `local function fn`. */
function fn(world: KlausSackWorld): ReturnType<Lua.fn> {
  // Lua 176-179, 186-188: the bank, build and idle clip are the definition's assets and the constructor's clip.
  const inst = new KlausSackInstance(world);
  // Lua 180: inst.entity:AddSoundEmitter()
  inst.AddSoundEmitter();
  // Lua 184: MakeSmallObstaclePhysics(inst, 1) is the prefab's `physics`; it adds the blocker tag.
  // Not ported (Lua 189-193): Winter's Feast draws the swap_chain symbols from their _winter ones.
  // Lua 198-200
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 208-209
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);
  // Lua 211-212
  const klaussacklock = addComponent(inst, 'klaussacklock', KlausSackLock<KlausSackInstance>);
  klaussacklock.SetOnUseKey(onuseklauskey);
  // Lua 214
  addComponent(inst, 'entitytracker', EntityTracker<PrefabInstance>);
  // Lua 216: MakeHauntableWork(inst)
  MakeHauntableWork(inst);
  // Lua 218: inst:DoTaskInTime(0, OnInit)
  inst.DoTaskInTime(0, OnInit);
  // Lua 220: inst.despawnday = TheWorld.state.cycles + TheWorld.state.winterlength
  inst.despawnday = world.cycles() + world.winterlength();
  // Not ported (Lua 222): TheWorld:PushEvent("ms_registerklaussack", inst); only klaussackspawner.lua listens to it.
  // Lua 224: inst.OnDropKey = function(klaus, key) OnDropKey(inst, key, klaus) end
  inst.OnDropKey = (klaus, key) => OnDropKey(inst, key, klaus);
  // Lua 226-228
  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad;
  inst.OnLoadPostPass = OnLoadPostPass;
  // Lua 230
  return inst;
}

/** Lua 233: Prefab("klaus_sack", fn, assets, prefabs). */
export function klausSackPrefabs(
  world: KlausSackWorld,
): Readonly<Record<typeof KLAUS_SACK_ID, PrefabEntityDefinition<KlausSackInstance>>> {
  return {
    [KLAUS_SACK_ID]: {
      fn: () => fn(world),
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
      physics: { make: MakeSmallObstaclePhysics, radius: CONFIG.physicsRadius },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const klausSackRegistration = {
  create: klausSackPrefabs,
  families: { klausSacks: definePrefabIds([KLAUS_SACK_ID], true) },
};
