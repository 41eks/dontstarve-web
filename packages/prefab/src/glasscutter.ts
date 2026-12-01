import type { ItemEntity } from '@dontstarve-web/inventory';
import { DamageTypeBonus } from '../../componets/src/damagetypebonus';
import { Weapon } from '../../componets/src/weapon';
import { addComponent } from './components';
import { skinArchive, type EquipmentArtOwner, type EquipmentVisualFactory } from './equipmentVisual';
import {
  GLASSCUTTER_CONFIG as CONFIG,
  type fn as LuaFactory,
  type onattack as OnAttack,
  type onequip as OnEquip,
  type onunequip as OnUnequip,
} from './generated/glasscutter.schema';
import { bindItemWorld, GROUND_ITEM_DEFINITIONS, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunch } from './standardcomponents';

export { GLASSCUTTER_CONFIG } from './generated/glasscutter.schema';

const onattack: OnAttack = (inst, _attacker, target) => {
  const weapon = inst.components.weapon;
  if (weapon) {
    weapon.attackwear =
      target && !target.isRemoved && CONFIG.weapon.shadowTags.some(tag => target.hasTag(tag))
        ? CONFIG.weapon.shadowWear
        : CONFIG.weapon.normalWear;
  }
};

/** The Lua weapon and its damage-type bonus. The shared item config owns finiteuses and equippable. */
export function configureGlasscutterEntity(inst: ItemEntity): void {
  const weapon = addComponent(inst, 'weapon', Weapon<ItemEntity>, item => item.components.finiteuses);
  weapon.SetDamage(CONFIG.weapon.damage);
  weapon.SetOnAttack(onattack);
  inst.addTag('weapon');
  const bonus = addComponent(inst, 'damagetypebonus', DamageTypeBonus);
  bonus.AddBonus(CONFIG.weapon.bonusTag, inst, CONFIG.weapon.bonus);
}

const equipSounds: Readonly<Record<string, string>> = CONFIG.skinEquipSounds;

const onequip: OnEquip = (inst, owner) => {
  const { symbol, sourceSymbol, showOnEquip, hideOnEquip, equipEvent } = CONFIG.equip;
  const skin = skinArchive(CONFIG.prefab, CONFIG.skins, inst.skinId);
  if (skin && inst.skinId) {
    owner.PushEvent(equipEvent, inst.skinId);
    owner.AnimState.OverrideItemSkinSymbol(symbol, skin, sourceSymbol, inst.id, CONFIG.swapArchive);
  } else {
    owner.AnimState.OverrideSymbol(symbol, CONFIG.swapArchive, sourceSymbol);
  }
  owner.AnimState.Show(showOnEquip);
  owner.AnimState.Hide(hideOnEquip);
  const sound = inst.skinId === undefined ? undefined : equipSounds[inst.skinId];
  if (sound) {
    owner.SoundEmitter?.PlaySound(sound);
  }
};

const onunequip: OnUnequip = (inst, owner) => {
  const { hideOnUnequip, showOnUnequip, unequipEvent } = CONFIG.equip;
  owner.AnimState.Hide(hideOnUnequip);
  owner.AnimState.Show(showOnUnequip);
  if (inst.skinId) {
    owner.PushEvent(unequipEvent, inst.skinId);
  }
};

export const glasscutterVisual: EquipmentVisualFactory = inst => {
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

export function glasscutterPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  const assets = GROUND_ITEM_DEFINITIONS[CONFIG.prefab];
  const { archive, bank, clip: floatClip, symbol, clips, effects } = CONFIG.floating;
  const fn: LuaFactory = () => {
    const inst = world.newItem(CONFIG.prefab);
    const clip = CONFIG.clips[CONFIG.idle].name;
    inst.sprite.resetPresentation({ name: clip, billboard: true });
    // The floater switches to the floating_item bank of its declared archive.
    inst.AnimState.DeclareAnimationAssets([CONFIG.archive, archive], world.sprites.archives);
    inst.sprite.setAnimState(inst.AnimState.json, world.sprites.archives);
    inst.AnimState.SetBank(CONFIG.bank);
    inst.AnimState.SetBuild(CONFIG.archive);
    inst.AnimState.PlayAnimation(clip, CONFIG.loop);
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    bindItemWorld(inst, world, {
      floating: { bank, clip: clips[floatClip].name, symbol },
      skinArchives: CONFIG.skins,
      effects: effects.map(({ clips, ...effect }) => {
        const bankClips: Readonly<Record<string, { name: string }>> = clips;
        return { ...effect, clip: bankClips[effect.clip].name };
      }),
    });
    return inst;
  };
  return {
    fn,
    assets,
    assetOptions: { instancedAnimations: 'all' },
    skins: CONFIG.skins,
    onSpawned(inst) {
      world.configureItem(inst);
      MakeHauntableLaunch(inst, world.scheduler, CONFIG.haunt);
    },
  };
}
