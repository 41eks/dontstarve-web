import { LootDropper } from '../../componets/src/lootdropper';
import { addComponent, removeComponent } from './components';
import { getBoundWatchWorldContent } from '@dontstarve-web/signals';
import { SpriteState } from '@dontstarve-web/display';
import { Workable } from '../../componets/src/workable';
import definitions from './definitions.json' with { type: 'json' };
import { buildingPlacer, buildingPrefab, MakeBuildingContainer, MakeBuildingPersist } from './building';
import { PrefabInstance } from './prefabInstance';
import { PlaySound } from './sound';
import {
  DefaultBurntStructureFn,
  MakeMediumPropagator,
  MakeSmallBurnable,
  onloadBurnt,
  onsaveBurnt,
} from './standardcomponents';
import { spawnStructureLoot, STRUCTURE_LOOT_RECIPES } from './structureLoot';
import type { PrefabWorldContext } from './worldContext';

export const TREASURE_CHEST_ID = 'treasurechest' as const;
export type TreasureChestId = typeof TREASURE_CHEST_ID;

const declaration = definitions.animatedBuildings.treasurechest;

/** treasurechest.lua MakePlacer("treasurechest_placer", "chest", "treasure_chest", "closed"). */
export const TREASURE_CHEST_PLACER = buildingPlacer(declaration, 'chest');

/** treasurechest.lua MakeChest: shared by the chests it builds, each with its own burnt and sound branches here. */
export function onopen(inst: PrefabInstance): void {
  if (inst.hasTag('burnt')) {
    return;
  }
  inst.sprite.playOnce('open');
  PlaySound('dontstarve/wilson/chest_open', inst.position);
}

export function onclose(inst: PrefabInstance): void {
  if (inst.hasTag('burnt')) {
    return;
  }
  inst.sprite.playOnce('close');
  inst.sprite.pushAnimation('closed', false);
  PlaySound('dontstarve/wilson/chest_close', inst.position);
}

function onworked(inst: PrefabInstance): void {
  if (inst.hasTag('burnt')) {
    return;
  }
  inst.components.container?.DropEverything(inst.position);
  inst.components.container?.Close();
  inst.sprite.playOnce('hit');
  inst.sprite.pushAnimation('closed', false);
}

function onhammered(inst: PrefabInstance): void {
  if (inst.components.burnable?.IsBurning()) {
    inst.components.burnable.Extinguish();
  }
  inst.components.lootdropper!.DropLoot();
  inst.components.container?.DropEverything(inst.position);
  inst.worldServices?.fx?.collapse?.('small', inst.position, 'wood');
  inst.remove();
}

function onbuilt(inst: PrefabInstance): void {
  inst.sprite.playOnce('place');
  inst.sprite.pushAnimation('closed', false);
}

function regular_OnBurnt(inst: TreasureChestInstance): void {
  // Not ported (Lua 344-345): the upgraded chest and its inspect status are not implemented.
  //   inst.components.upgradeable.upgradetype = nil
  //   inst.components.inspectable.getstatus = nil
  // Not ported (Lua 347-360): the supported chest drops all items in DefaultBurntStructureFn below.
  //   if inst.components.container then
  //       inst.components.container:DropEverything(nil, true)
  //   end
  //   if regular_ShouldCollapse(inst) then
  //       inst.components.container:DropEverythingUpToMaxStacks(TUNING.COLLAPSED_CHEST_MAX_EXCESS_STACKS_DROPS)
  //       if not inst.components.container:IsEmpty() then
  //           regular_ConvertToCollapsed(inst, true, true)
  //           return
  //       end
  //   elseif inst.components.container ~= nil then
  //       inst.components.container:DropEverything()
  //   end
  // Lua 363: DefaultBurntStructureFn(inst)
  DefaultBurntStructureFn(inst);
  inst.components.burnable?.SetOnExtinguishFn(undefined);
  removeComponent(inst, 'burnable');
  removeComponent(inst, 'propagator');
}

/** treasurechest.lua MakeChest("treasurechest", "chest", "treasure_chest"), as far as it is ported. */
export class TreasureChestInstance extends PrefabInstance {
  constructor(world: PrefabWorldContext) {
    super(TREASURE_CHEST_ID, new SpriteState({ name: 'closed', held: true, billboard: true }));
    const { fire, scheduler } = world;
    if (!fire || !scheduler) {
      throw new Error("A treasurechest needs the world's fire effects and scheduler");
    }
    this.BindWorld(world);
    MakeBuildingPersist(this);
    const { OnSave: saveBuilding } = this;
    this.OnSave = (inst, data) => {
      saveBuilding!(inst, data);
      onsaveBurnt(inst, data);
    };
    this.OnLoad = onloadBurnt;
    this.addTag('structure');
    this.addTag('chest');
    const container = MakeBuildingContainer(this, TREASURE_CHEST_ID, world);
    container.onopenfn = onopen;
    container.onclosefn = onclose;
    const workable = addComponent(this, 'workable', Workable);
    workable.SetWorkAction('HAMMER');
    workable.SetWorkLeft(2);
    workable.SetOnWorkCallback(onworked);
    workable.SetOnFinishCallback(onhammered);
    addComponent(this, 'lootdropper', LootDropper, spawnStructureLoot(this), STRUCTURE_LOOT_RECIPES);
    this.ListenForEvent('onbuilt', () => onbuilt(this));
    // Lua 168-169: MakeSmallBurnable(inst, nil, nil, true) and MakeMediumPropagator(inst)
    const burnable = MakeSmallBurnable(this, undefined, undefined, true, undefined, { fire, scheduler });
    MakeMediumPropagator(this, { scheduler, watchWorldContent: getBoundWatchWorldContent() });
    burnable.SetOnExtinguishFn(() => PlaySound('dontstarve/common/fireOut', this.position));
    // Lua 407: inst.components.burnable:SetOnBurntFn(regular_OnBurnt)
    burnable.SetOnBurntFn(() => regular_OnBurnt(this));
  }
}

export function treasureChestPrefabs(world: PrefabWorldContext) {
  return {
    [TREASURE_CHEST_ID]: {
      ...buildingPrefab(declaration, 'chest', undefined, () => new TreasureChestInstance(world)),
      // MakeChest: MiniMapEntity:SetIcon(name..".png").
      minimapIcon: 'treasurechest.png',
    },
  };
}
