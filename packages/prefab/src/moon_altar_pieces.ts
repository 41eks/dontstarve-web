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
import { MOON_ALTAR_CROWN_CONFIG } from './generated/moon_altar_crown.schema';
import { bindItemWorld, GROUND_ITEM_DEFINITIONS, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import type { EquipmentArtOwner } from './equipmentVisual';
import { MakeSmallHeavyObstaclePhysics } from './standardcomponents';

export { MOON_ALTAR_CROWN_CONFIG } from './generated/moon_altar_crown.schema';
export const MOON_ALTAR_CROWN_ID = MOON_ALTAR_CROWN_CONFIG.prefab;
/** The moon_altar's three pieces, and the crown of the unported moon_altar_cosmic. */
export const MOON_ALTAR_PIECE_IDS = [...CONFIG.stages[2].loot, MOON_ALTAR_CROWN_ID] as const;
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

/**
 * makepiece's socket_product: the altar a piece is socketed into. The crown's is moon_altar_cosmic, which is not ported,
 * so it is left unset and a fissure refuses the crown rather than spawning a missing prefab.
 */
const SOCKET_PRODUCTS: Partial<Record<string, MoonAltarPiece['_socket_product']>> = { moon_altar_glass: 'moon_altar' };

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

/**
 * moon_altar_pieces.lua makepiece. MakeSmallHeavyObstaclePhysics comes from the definition's `physics`; bindItemWorld's
 * inventory flight stands in for the item physics heavyobstaclephysics switches to while a piece is dropped, and gives
 * the landing that SetSinks needs.
 */
export function moonAltarPiecePrefab(
  id: (typeof MOON_ALTAR_PIECE_IDS)[number],
  world: ItemPrefabWorld,
): ItemPrefabDefinition {
  const art = GROUND_ITEM_DEFINITIONS[id];
  const build = art.buildArchives[0]!.slice(0, -4);
  return {
    assets: art,
    minimapIcon: `${id}_piece.png`,
    physics: { make: MakeSmallHeavyObstaclePhysics, radius: RADIUS },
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
      inst._socket_product = SOCKET_PRODUCTS[id];
      bindItemWorld(inst, world);
      const heavyobstaclephysics = addComponent(inst, 'heavyobstaclephysics', HeavyObstaclePhysics);
      heavyobstaclephysics.SetRadius(RADIUS);
      heavyobstaclephysics.MakeSmallObstacle();
      inst.components.inventoryitem.cangoincontainer = false;
      inst.components.inventoryitem.SetSinks(true);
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
