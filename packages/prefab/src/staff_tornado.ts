import type { ItemEntity } from '@dontstarve-web/inventory';
import { Vector3 } from 'three';
import { SpellCaster, type SpellFn } from '../../componets/src/spellcaster';
import { addComponent } from './components';
import { skinArchive, type EquipmentArtOwner, type EquipmentVisualFactory } from './equipmentVisual';
import { STAFF_TORNADO_CONFIG as CONFIG } from './generated/staff_tornado.schema';
import type * as Lua from './generated/staff_tornado.schema';
import { bindItemWorld, GROUND_ITEM_DEFINITIONS, recordedFloatingArt, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { PrefabInstance } from './prefabInstance';
import { MakeHauntableLaunch } from './standardcomponents';
import { TornadoInstance } from './tornado';
import { SpawnPrefab } from './SpawnPrefab';

/** prefabs/staff_tornado.lua's staff_tornado. The tornado its spell spawns is ./tornado. */
export { STAFF_TORNADO_CONFIG } from './generated/staff_tornado.schema';

// Lua 13-17
const getspawnlocation: Lua.getspawnlocation = (inst, target) => {
  const { x: x1, z: z1 } = inst.getPosition();
  const { x: x2, z: z2 } = target.getPosition();
  const { spawnFraction } = CONFIG.cast;
  return new Vector3(x1 + spawnFraction * (x2 - x1), 0, z1 + spawnFraction * (z2 - z1));
};

const linkedSkins: Readonly<Record<string, string>> = CONFIG.linkedSkins;

// Lua 19-32
const spawntornado: Lua.spawntornado = (staff, target) => {
  // Lua 20: staff_tornado_init_fn's linked_skinname. The server's skin_id is not ported.
  const linked_skinname = staff.skinId === undefined ? undefined : linkedSkins[staff.skinId];
  const tornado = SpawnPrefab(CONFIG.cast.prefab, getspawnlocation(staff, target), linked_skinname);
  if (!(tornado instanceof TornadoInstance)) {
    throw new Error(`${CONFIG.prefab} needs SpawnPrefab("${CONFIG.cast.prefab}")`);
  }
  const { owner } = staff.components.inventoryitem;
  tornado.WINDSTAFF_CASTER = owner instanceof PrefabInstance ? owner : undefined;
  tornado.WINDSTAFF_CASTER_ISPLAYER =
    tornado.WINDSTAFF_CASTER !== undefined && tornado.WINDSTAFF_CASTER.hasTag('player');
  // Lua 23 is the spawn's position.
  tornado.components.knownlocations.RememberLocation(CONFIG.cast.location, target.getPosition());

  // Not ported (Lua 26-29): the names a player's death by it shows; nothing reads them (player_common_extensions.ts).
  //   if tornado.WINDSTAFF_CASTER_ISPLAYER then
  //     tornado.overridepkname = tornado.WINDSTAFF_CASTER:GetDisplayName()
  //     tornado.overridepkpet = true
  //   end

  // Lua 31
  staff.components.finiteuses.use(CONFIG.cast.use);
};

/** spellcaster:CastSpell's call of the spell: CanCast let it through with canuseontargets alone, so it has a target. */
const castspell: SpellFn<ItemEntity> = (staff, target, pos) => {
  if (!(target instanceof PrefabInstance)) {
    throw new Error(`${CONFIG.prefab} casts on an entity`);
  }
  spawntornado(staff, target, pos);
};

// Lua 34-44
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

// Lua 46-53
const onunequip: Lua.onunequip = (inst, owner) => {
  const { hideOnUnequip, showOnUnequip, unequipEvent } = CONFIG.equip;
  if (inst.skinId !== undefined) {
    owner.PushEvent(unequipEvent, inst.skinId);
  }
  owner.AnimState.Hide(hideOnUnequip);
  owner.AnimState.Show(showOnUnequip);
};

export const staffTornadoVisual: EquipmentVisualFactory = inst => {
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

/** staff_fn's spellcaster. The shared item config owns finiteuses, equippable, inspectable and inventoryitem. */
export function configureStaffTornadoEntity(inst: ItemEntity): void {
  // Not ported (Lua 74-75): controller_use_attack_distance and controller_should_use_attack_target aim the cast of a
  // game controller, which the project does not have.
  // Lua 77: CASTSPELL's action string; the spellcaster's own spelltype stays unset, so anyone can cast.
  inst.spelltype = CONFIG.spelltype;
  // Lua 105-110
  const spellcaster = addComponent(inst, 'spellcaster', SpellCaster<ItemEntity>);
  spellcaster.canuseontargets = true;
  spellcaster.canonlyuseonworkable = true;
  spellcaster.canonlyuseoncombat = true;
  spellcaster.quickcast = true;
  spellcaster.SetSpellFn(castspell);
  // Not ported (Lua 111): spellcaster.castingstate = "castspell_tornado", which no Lua reads.
}

/** Prefab("staff_tornado", staff_fn, assets, prefabs), Lua 175. */
export function staffTornadoPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  const assets = GROUND_ITEM_DEFINITIONS[CONFIG.prefab];
  const floatingArt = recordedFloatingArt(CONFIG);
  const staff_fn: Lua.staff_fn = () => {
    const inst = world.newItem(CONFIG.prefab);
    // Lua 65-67
    const clip = CONFIG.clips[CONFIG.idle].name;
    inst.sprite.resetPresentation({ name: clip, billboard: true });
    // The floater switches to the floating_item bank of its declared archive.
    inst.AnimState.DeclareAnimationAssets([CONFIG.archive, CONFIG.floating.archive], world.sprites.archives);
    inst.sprite.setAnimState(inst.AnimState.json, world.sprites.archives);
    inst.AnimState.SetBank(CONFIG.bank);
    inst.AnimState.SetBuild(CONFIG.archive);
    inst.AnimState.PlayAnimation(clip, CONFIG.loop);
    // Lua 69-72
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    // Lua 63, 79-80: the inventory physics and the floater.
    bindItemWorld(inst, world, floatingArt);
    return inst;
  };
  return {
    fn: staff_fn,
    assets,
    assetOptions: { instancedAnimations: 'all' },
    skins: CONFIG.skins,
    onSpawned(inst) {
      world.configureItem(inst);
      // Lua 113
      MakeHauntableLaunch(inst);
    },
  };
}
