import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Vector3 } from 'three';
import { FindWalkableOffset, PI2 } from '../../behaviours/src/simutil';
import { ShadowLevel } from '../../componets/src/shadowlevel';
import { Weapon } from '../../componets/src/weapon';
import { addComponent } from './components';
import { skinArchive, type EquipmentArtOwner, type EquipmentVisualFactory } from './equipmentVisual';
import { RUINS_BAT_CONFIG as CONFIG } from './generated/ruins_bat.schema';
import type * as Lua from './generated/ruins_bat.schema';
import { bindItemWorld, GROUND_ITEM_DEFINITIONS, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { IsPointNearHole } from './mapEntities';
import { PrefabInstance, type EntityQuery } from './prefabInstance';
import { ShadowtentacleInstance } from './shadowtentacle';
import { MakeHauntableLaunch } from './standardcomponents';
import { IsPassableAtPoint } from './walkablePlatformMap';

/** prefabs/ruins_bat.lua. The shadow tentacle its blows raise is ./shadowtentacle. */
export { RUINS_BAT_CONFIG } from './generated/ruins_bat.schema';

// Lua 12-22
const onequip: Lua.onequip = (inst, owner) => {
  const { symbol, sourceSymbol, showOnEquip, hideOnEquip, equipEvent } = CONFIG.equip;
  const skin_build = skinArchive(CONFIG.prefab, CONFIG.skins, inst.skinId);
  if (skin_build !== undefined && inst.skinId !== undefined) {
    owner.PushEvent(equipEvent, inst.skinId);
    owner.AnimState.OverrideItemSkinSymbol(symbol, skin_build, sourceSymbol, inst.id, CONFIG.swapBuild);
  } else {
    owner.AnimState.OverrideSymbol(symbol, CONFIG.swapBuild, sourceSymbol);
  }
  owner.AnimState.Show(showOnEquip);
  owner.AnimState.Hide(hideOnEquip);
};

// Lua 24-31
const onunequip: Lua.onunequip = (inst, owner) => {
  const { hideOnUnequip, showOnUnequip, unequipEvent } = CONFIG.equip;
  owner.AnimState.Hide(hideOnUnequip);
  owner.AnimState.Show(showOnUnequip);
  if (inst.skinId !== undefined) {
    owner.PushEvent(unequipEvent, inst.skinId);
  }
};

export const ruinsBatVisual: EquipmentVisualFactory = inst => {
  let wearer: EquipmentArtOwner | undefined;
  return {
    onequip(owner) {
      wearer = owner;
      onequip(inst, owner);
    },
    onunequip() {
      if (wearer) {
        onunequip(inst, wearer);
        wearer = undefined;
      }
    },
  };
};

/** Lua 33-35. `sim` answers for TheWorld.Map, a global in the Lua. */
const NoHoles =
  (sim: EntityQuery): Lua.NoHoles =>
  pt =>
    !IsPointNearHole(sim, new Vector3(pt.x, pt.y, pt.z));

// Lua 37-58
const onattack: Lua.onattack = (inst, owner, target) => {
  const { prefab, chance, radius, attempts, sounds } = CONFIG.tentacle;
  // Lua 38: TryLuckRoll is the plain chance, as there is no luck stat.
  if (Math.random() <= chance) {
    // Lua 39-45
    let pt: Vector3;
    if (target !== undefined && target.isValid?.() !== false) {
      pt = target.getPosition();
    } else {
      pt = owner.getPosition();
      target = undefined;
    }
    const map = inst.worldServices?.map;
    if (!map || !(owner instanceof PrefabInstance)) {
      throw new Error(`${CONFIG.prefab} needs TheWorld.Map and an owner in the world`);
    }
    // The bat is in its owner's inventory, which no world query holds, so the owner's TheSim answers.
    const sim = owner.TheSim;
    // Lua 46: allow_water is false and allow_boats true, so a point is walkable on the ground or a platform. check_los is
    // false, and ignore_walls and ignore_teleportchecks are true: neither walls nor teleport permission count.
    const ground = {
      isAboveGroundAtPoint: (x: number, _y: number, z: number) =>
        IsPassableAtPoint(sim, (gx, gz) => map.isPassableAtPoint(new Vector3(gx, 0, gz)), x, z),
    };
    const offset = FindWalkableOffset(
      ground,
      pt,
      Math.random() * PI2,
      dstUnitsToWorld(radius),
      attempts,
      NoHoles(sim),
    )?.offset;
    // Lua 47
    if (offset !== undefined) {
      // Lua 48-49
      for (const sound of sounds) {
        inst.SoundEmitter!.PlaySound(sound);
      }
      // Lua 50, 53
      const tentacle = inst.worldServices?.spawnPrefab?.(prefab, new Vector3(pt.x + offset.x, 0, pt.z + offset.z));
      if (!(tentacle instanceof ShadowtentacleInstance)) {
        throw new Error(`${CONFIG.prefab} needs SpawnPrefab("${prefab}")`);
      }
      // Lua 52
      tentacle.owner = owner;
      // Lua 54
      tentacle.components.combat.SetTarget(target);
    }
  }
};

/** fn's weapon and shadowlevel. The shared item config owns finiteuses, equippable, inspectable and inventoryitem. */
export function configureRuinsBatEntity(inst: ItemEntity): void {
  // Lua 65
  inst.AddSoundEmitter();
  // Lua 88-90
  const weapon = addComponent(inst, 'weapon', Weapon<ItemEntity>, item => item.components.finiteuses);
  weapon.SetDamage(CONFIG.damage);
  weapon.SetOnAttack(onattack);
  // Lua 109-110
  addComponent(inst, 'shadowlevel', ShadowLevel).SetDefaultLevel(CONFIG.shadowLevel);
}

/** Prefab("ruins_bat", fn, assets, prefabs), Lua 117. */
export function ruinsBatPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  const assets = GROUND_ITEM_DEFINITIONS[CONFIG.prefab];
  const fn: Lua.fn = () => {
    const inst = world.newItem(CONFIG.prefab);
    const clip = CONFIG.clips[CONFIG.idle].name;
    inst.sprite.resetPresentation({ name: clip, billboard: true });
    inst.AnimState.DeclareAnimationAssets([CONFIG.archive], world.sprites.archives);
    inst.sprite.setAnimState(inst.AnimState.json, world.sprites.archives);
    inst.AnimState.SetBank(CONFIG.bank);
    inst.AnimState.SetBuild(`${CONFIG.build}.zip`);
    inst.AnimState.PlayAnimation(clip, CONFIG.loop);
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    // MakeInventoryPhysics and SetSinks(true); it has no floater.
    bindItemWorld(inst, world);
    return inst;
  };
  return {
    fn,
    assets,
    assetOptions: { instancedAnimations: 'all' },
    skins: CONFIG.skins,
    onSpawned(inst) {
      world.configureItem(inst);
      MakeHauntableLaunch(inst);
    },
  };
}
