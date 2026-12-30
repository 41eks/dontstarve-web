import { TheSim } from './TheSim';
import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import { addComponent } from './components';
import { Fuel } from '../../componets/src/fuel';
import { Inspectable } from '../../componets/src/inspectable';
import { Leader } from '../../componets/src/leader';
import { luaFunction } from '../../componets/src/luaTrace';
import { FindWalkableOffset } from '../../behaviours/src/simutil';
import { bindBurnableItem } from './burnableItems';
import { FriendlyFruitFlyInstance, FRIENDLYFRUITFLY_ID } from './friendlyfruitfly';
import { FRUITFLYFRUIT_CONFIG as CONFIG } from './generated/fruitflyfruit.schema';
import type * as Lua from './generated/fruitflyfruit.schema';
import catalog from './groundItems.json' with { type: 'json' };
import { bindItemWorld, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunch, MakeInventoryPhysics } from './standardcomponents';
import { SpawnPrefab } from './SpawnPrefab';

export { FRUITFLYFRUIT_CONFIG } from './generated/fruitflyfruit.schema';
export const FRUITFLYFRUIT_ID = CONFIG.prefab;
/** fruitassets' INV_IMAGE fruitflyfruit_dead, beside the fruit's own image, in the inventory atlas. */
const DEAD_IMAGE = catalog.items.fruitflyfruit.inventoryImageVariants['fruitflyfruit_dead.tex'];
if (DEAD_IMAGE.icon !== `${CONFIG.dead.image}.tex`) {
  throw new Error('fruitflyfruit needs its dead inventory image');
}

/** fruitfly.lua fruitfn's inst: the leader of the friendly fruit fly. */
export class FruitFlyFruitInstance extends ItemEntity {
  declare readonly components: ItemEntity['components'] & {
    leader: Leader;
    inspectable: Inspectable;
    fuel?: Fuel;
  };
  /** The item world fn was made in: OnInit's FindFirstEntityWithTag and SpawnPrefab, and OnLoseChild's burnable. */
  fruitWorld!: ItemPrefabWorld;
}

registerItemEntityClass(FRUITFLYFRUIT_ID, (...args) => new FruitFlyFruitInstance(...args));

/** Lua 471-504. */
export const OnLoseChild: Lua.OnLoseChild = luaFunction('OnLoseChild', (inst, child) => {
  void child;
  // Lua 472
  if (!inst.hasTag(CONFIG.tags[0])) {
    // Lua 473
    return;
  }
  // Lua 476: inst:AddComponent("perishable"). Every ItemEntity has its perishable, without a perish time until here.
  // Lua 477: SetPerishTime leaves it paused, as perishable.lua does without an update task.
  inst.components.perishable.SetPerishTime(CONFIG.dead.perishTime);
  // Lua 478
  inst.addTag(CONFIG.dead.tag);
  // Lua 479
  inst.components.inventoryitem.ChangeImageName(DEAD_IMAGE.icon, DEAD_IMAGE.atlas);
  // Lua 480
  inst.AnimState.PlayAnimation(CONFIG.clips.idle_dead.name);
  // Lua 481
  inst.removeTag(CONFIG.tags[0]);

  // Not ported (Lua 486-498): the V2C refresh of the inventory tile, RemoveFromOwner(true) and the owner's container or
  // inventory GiveItem with ignoresound set, which show_spoilage needs because the Lua tile does not refresh itself. The
  // item tile here reads the inventory image and the perishable's freshness as signals, so it shows both at once.
  //   if inst.components.inventoryitem:IsHeld() then
  //       local owner = inst.components.inventoryitem.owner
  //       inst.components.inventoryitem:RemoveFromOwner(true)
  //       if owner.components.container ~= nil then ... GiveItem(inst) ...
  //       elseif owner.components.inventory ~= nil then ... GiveItem(inst) ... end
  //   end

  // Lua 500-501
  addComponent(inst, 'fuel', Fuel).fuelvalue = CONFIG.dead.fuel;
  // Lua 502-503: MakeSmallBurnable(inst, TUNING.SMALL_BURNTIME) and MakeSmallPropagator(inst), with the item's fire.
  bindBurnableItem(inst, inst.fruitWorld, CONFIG.dead.burnable.fxLevel);
});

/** Lua 506-508. */
export const getstatus: Lua.getstatus = luaFunction('getstatus', inst =>
  !inst.hasTag(CONFIG.tags[0]) ? CONFIG.dead.status : undefined,
);

/** Lua 510-514. */
export const OnPreLoad: Lua.OnPreLoad = luaFunction('OnPreLoad', (inst, data) => {
  // Lua 511
  if (data !== undefined && data.deadchild) {
    // Lua 512: OnLoseChild(inst), whose child is nil.
    OnLoseChild(inst, undefined as never);
  }
});

/** Lua 518-520. */
export const OnSave: Lua.OnSave_L518C1 = luaFunction('OnSave', (inst, data) => {
  // Lua 519: `not HasTag(...) or nil` leaves a living fruit's record without the field.
  if (!inst.hasTag(CONFIG.tags[0])) {
    data.deadchild = true;
  }
});

/** Lua 520-529. */
export const SpawnFriendlyFruitFly: Lua.SpawnFriendlyFruitFly = luaFunction('SpawnFriendlyFruitFly', inst => {
  // Lua 521
  const { x, y, z } = inst.getPosition();
  // Lua 522: FindWalkableOffset(Vector3(x, y, z), math.random() * TWOPI, 35, 12, true). check_los is not modelled.
  const map = inst.fruitWorld.actionMap;
  const offset = map
    ? FindWalkableOffset(
        {
          isAboveGroundAtPoint: (px, py, pz, allow_water) =>
            map.isAboveGroundAtPoint(new Vector3(px, py, pz), allow_water ?? false),
        },
        new Vector3(x, y, z),
        Math.random() * 2 * Math.PI,
        dstUnitsToWorld(CONFIG.init.spawn.distance),
        CONFIG.init.spawn.attempts,
      )?.offset
    : undefined;
  // Lua 523
  const position = new Vector3(offset !== undefined ? offset.x + x : x, 0, offset !== undefined ? offset.z + z : z);
  const fruitfly = SpawnPrefab(FRIENDLYFRUITFLY_ID, position);
  // Lua 524
  if (fruitfly instanceof FriendlyFruitFlyInstance) {
    // Lua 525: fruitfly.Physics:Teleport(...); the spawn placed it there.
    fruitfly.setPosition(position.x, 0, position.z);
    // Lua 526
    fruitfly.FacePoint(new Vector3(x, y, z));
    // Lua 527
    return fruitfly;
  }
  return undefined;
});

/** Lua 531-542. */
export const OnInit: Lua.OnInit = luaFunction('OnInit', inst => {
  // Lua 532
  if (inst.hasTag(CONFIG.tags[0])) {
    // Lua 534: TheSim:FindFirstEntityWithTag("friendlyfruitfly"); only the friendly fruit fly has the tag.
    const found = TheSim.FindFirstEntityWithTag('friendlyfruitfly');
    const fruitfly = found instanceof FriendlyFruitFlyInstance ? found : SpawnFriendlyFruitFly(inst);
    // Lua 535-538
    if (
      fruitfly !== undefined &&
      fruitfly.components.health !== undefined &&
      !fruitfly.components.health.IsDead() &&
      fruitfly.components.follower.leader !== inst
    ) {
      // Lua 539
      fruitfly.components.follower.SetLeader(inst);
    }
  }
});

/** Lua 544-583. */
export const fruitfn = (world: ItemPrefabWorld): FruitFlyFruitInstance => {
  // Lua 545-549: CreateEntity, Transform, AnimState and Network are the item registry's inst.
  const inst = world.newItem(FRUITFLYFRUIT_ID, (...args) => new FruitFlyFruitInstance(...args));
  inst.fruitWorld = world;
  // Lua 551: MakeInventoryPhysics(inst) is the definition's physics.
  // Lua 553-555
  inst.sprite.resetPresentation({ name: CONFIG.initialClip, held: !CONFIG.loop, billboard: true });
  // Lua 557-559
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 561: MakeInventoryFloatable(inst, "med", nil, 0.7), from the ground art's floater.
  bindItemWorld(inst, world);
  // Lua 563-567: SetPristine and the client return.

  // Lua 569-570
  const leader = addComponent(inst, 'leader', Leader);
  leader.onremovefollower = (owner, follower) => OnLoseChild(owner as FruitFlyFruitInstance, follower as never);
  // Lua 571-572
  const inspectable = addComponent(inst, 'inspectable', Inspectable);
  inspectable.getstatus = () => getstatus(inst);
  // Lua 573: inventoryitem is the ItemEntity's.

  // Lua 575
  MakeHauntableLaunch(inst);

  // Lua 577-578
  inst.OnPreLoad = OnPreLoad;
  inst.OnSave = OnSave;

  // Lua 580
  inst.DoTaskInTime(CONFIG.init.delay, () => OnInit(inst));

  // Lua 582
  return inst;
};

/** fruitfly.lua's Prefab("fruitflyfruit", fruitfn, fruitassets, fruitprefabs). */
export function fruitflyfruitPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return {
    [FRUITFLYFRUIT_ID]: {
      fn: () => fruitfn(world),
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
      // Lua 551: MakeInventoryPhysics(inst)
      physics: {
        make: (inst, radius) => MakeInventoryPhysics(inst, undefined, radius),
        radius: CONFIG.physics.radius,
      },
      onSpawned(inst) {
        world.configureItem(inst);
      },
    },
  };
}
