import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import type { EquipmentOwner } from '../../signals/src/equipment';
import { Equippable } from '../../componets/src/equippable';
import { Hauntable } from '../../componets/src/hauntable';
import { HeavyObstaclePhysics } from '../../componets/src/heavyobstaclephysics';
import { Repairer } from '../../componets/src/repairer';
import { Submersible } from '../../componets/src/submersible';
import { SymbolSwapData } from '../../componets/src/symbolswapdata';
import { addComponent } from './components';
import { MOON_ALTAR_CONFIG as CONFIG } from './generated/moon_altar.schema';
import { bindItemWorld, GROUND_ITEM_DEFINITIONS, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import type { EquipmentArtOwner } from './equipmentVisual';
import { MakeSmallObstaclePhysics } from './standardcomponents';

export const MOON_ALTAR_PIECE_IDS = CONFIG.stages[2].loot;
const RADIUS = 0.1;

export function isMoonAltarPiece(id: string): id is (typeof MOON_ALTAR_PIECE_IDS)[number] {
  return MOON_ALTAR_PIECE_IDS.some(prefab => prefab === id);
}

export class MoonAltarPiece extends ItemEntity {
  declare readonly components: ItemEntity['components'] & {
    heavyobstaclephysics: HeavyObstaclePhysics;
    submersible: Submersible;
    symbolswapdata: SymbolSwapData;
  };
  _socket_product?: 'moon_altar';
}

for (const id of MOON_ALTAR_PIECE_IDS) {
  registerItemEntityClass(id, (...args) => new MoonAltarPiece(...args));
}

type PieceOwner = EquipmentOwner & Partial<Pick<EquipmentArtOwner, 'AnimState'>>;

function onequip(inst: MoonAltarPiece, owner: PieceOwner): void {
  const { build, symbol } = inst.components.symbolswapdata;
  if (build && symbol) {
    owner.AnimState?.OverrideSymbol('swap_body', `${build}.zip`, symbol);
  }
}

function onunequip(_inst: MoonAltarPiece, owner: PieceOwner): void {
  owner.AnimState?.ClearOverrideSymbol('swap_body');
}

export function moonAltarPiecePrefab(
  id: (typeof MOON_ALTAR_PIECE_IDS)[number],
  world: ItemPrefabWorld,
): ItemPrefabDefinition {
  const art = GROUND_ITEM_DEFINITIONS[id];
  const build = art.buildArchives[0]!.slice(0, -4);
  return {
    assets: art,
    minimapIcon: `${id}_piece.png`,
    physics: { make: MakeSmallObstaclePhysics, radius: RADIUS },
    fn: () => {
      const inst = world.newItem(id);
      if (!(inst instanceof MoonAltarPiece)) {
        throw new Error(`Expected altar piece ${id}`);
      }
      inst.AddSoundEmitter();
      inst.physicsRadiusOverride = RADIUS;
      inst.sprite.resetPresentation({ name: art.animation, held: !art.loop, billboard: true });
      for (const tag of ['blocker', 'irreplaceable', 'nonpotatable', 'heavy']) {
        inst.addTag(tag);
      }
      if (id === 'moon_altar_glass') {
        inst._socket_product = 'moon_altar';
      }
      bindItemWorld(inst, world);
      addComponent(inst, 'heavyobstaclephysics', HeavyObstaclePhysics);
      inst.components.inventoryitem.cangoincontainer = false;
      const equip = addComponent(inst, 'equippable', Equippable<MoonAltarPiece>, 'body');
      equip.SetOnEquip(onequip);
      equip.SetOnUnequip(onunequip);
      equip.walkspeedmult = 0.15;
      addComponent(
        inst,
        'repairer',
        Repairer,
        CONFIG.repairable.material,
        CONFIG.workable.maxWork / CONFIG.stages.length,
      );
      addComponent(inst, 'submersible', Submersible);
      addComponent(inst, 'symbolswapdata', SymbolSwapData).SetData(build, 'swap_body');
      addComponent(inst, 'hauntable', Hauntable, world.scheduler).SetHauntValue(CONFIG.haunt);
      if (world.worldEvents) {
        inst.onRemove(world.worldEvents.on('calling_moon_relics', data => data.caller.RegisterDevice(inst)));
      }
      return inst;
    },
    onSpawned: inst => world.configureItem(inst),
  };
}
