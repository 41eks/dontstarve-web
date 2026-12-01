import type { ItemEntity } from '@dontstarve-web/inventory';
import { ShadowLevel } from '../../componets/src/shadowlevel';
import { Tool } from '../../componets/src/tool';
import { addComponent } from './components';
import { skinArchive, type EquipmentArtOwner, type EquipmentVisualFactory } from './equipmentVisual';
import {
  MULTITOOL_AXE_PICKAXE_CONFIG as CONFIG,
  type fn as LuaFactory,
  type onequip as OnEquip,
  type onunequip as OnUnequip,
} from './generated/multitool_axe_pickaxe.schema';
import { bindItemWorld, GROUND_ITEM_DEFINITIONS, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { AddFiniteUses, AddWeapon } from './handTool';
import { MakeHauntableLaunch } from './standardcomponents';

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
};

const onunequip: OnUnequip = (inst, owner) => {
  const { hideOnUnequip, showOnUnequip, unequipEvent } = CONFIG.equip;
  owner.AnimState.Hide(hideOnUnequip);
  owner.AnimState.Show(showOnUnequip);
  if (inst.skinId) {
    owner.PushEvent(unequipEvent, inst.skinId);
  }
};

export const multitoolAxePickaxeVisual: EquipmentVisualFactory = inst => {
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

export function configureMultitoolAxePickaxeEntity(inst: ItemEntity): void {
  AddWeapon(inst, CONFIG.damage, true);
  const tool = addComponent(inst, 'tool', Tool);
  tool.SetAction('CHOP', CONFIG.efficiency.CHOP);
  tool.SetAction('MINE', CONFIG.efficiency.MINE);
  tool.EnableToughWork(CONFIG.tough);
  AddFiniteUses(inst, CONFIG.uses, 'CHOP', CONFIG.consumption.CHOP);
  inst.components.finiteuses.setConsumption('MINE', CONFIG.consumption.MINE);
}

export function multitoolAxePickaxePrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  const assets = GROUND_ITEM_DEFINITIONS[CONFIG.prefab];
  const { archive, bank, clip: floatClip, symbol, clips, effects } = CONFIG.floating;
  const floatingArt = {
    floating: { bank, clip: clips[floatClip].name, symbol },
    skinArchives: CONFIG.skins,
    effects: effects.map(({ clips, ...effect }) => {
      const bankClips: Readonly<Record<string, { name: string }>> = clips;
      return { ...effect, clip: bankClips[effect.clip].name };
    }),
  };
  const fn: LuaFactory = () => {
    const inst = world.newItem(CONFIG.prefab);
    const clip = CONFIG.clips[CONFIG.idle].name;
    inst.AddSoundEmitter();
    inst.sprite.resetPresentation({ name: clip, billboard: true });
    inst.AnimState.DeclareAnimationAssets([CONFIG.archive, archive], world.sprites.archives);
    inst.sprite.setAnimState(inst.AnimState.json, world.sprites.archives);
    inst.AnimState.SetBank(CONFIG.bank);
    inst.AnimState.SetBuild(CONFIG.archive);
    inst.AnimState.PlayAnimation(clip, CONFIG.loop);
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    bindItemWorld(inst, world, floatingArt);
    return inst;
  };
  return {
    fn,
    assets,
    assetOptions: { instancedAnimations: 'all' },
    skins: CONFIG.skins,
    onSpawned(inst) {
      world.configureItem(inst);
      addComponent(inst, 'shadowlevel', ShadowLevel).SetDefaultLevel(CONFIG.shadowLevel);
      MakeHauntableLaunch(inst, world.scheduler, CONFIG.haunt);
    },
  };
}
