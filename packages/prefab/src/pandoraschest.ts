import { addComponent } from './components';
import { SpriteState } from '@dontstarve-web/display';
import { Inspectable } from '../../componets/src/dragonflySignatures';
import { Hauntable } from '../../componets/src/hauntable';
import { RoseInspectable } from '../../componets/src/pandoraschestSignatures';
import definitions from './definitions.json' with { type: 'json' };
import { buildingPlacer, buildingPrefab, MakeBuildingContainer, MakeBuildingPersist } from './building';
import { PrefabInstance } from './prefabInstance';
import { onclose, onopen } from './treasurechest';
import type { PrefabWorldContext } from './worldContext';
import { MakeSnowCovered, MakeSnowCoveredPristine, SetLunarHailBuildupAmountSmall } from './standardcomponents';

export const PANDORAS_CHEST_ID = 'pandoraschest' as const;
export type PandorasChestId = typeof PANDORAS_CHEST_ID;
/** tuning.lua HAUNT_TINY. */
const HAUNT_TINY = 1;

const declaration = definitions.animatedBuildings.pandoraschest;

export const PANDORAS_CHEST_PLACER = buildingPlacer(declaration, 'pandoras_chest');

/**
 * treasurechest.lua MakeChest("pandoraschest", "pandoras_chest", "pandoras_chest", indestructible = true,
 * pandora_master_postinit): a 3 x 3 container with no workable, lootdropper or burnable, and no skins.
 */
export class PandorasChestInstance extends PrefabInstance {
  constructor(world: PrefabWorldContext) {
    super(PANDORAS_CHEST_ID, new SpriteState({ name: 'closed', held: true, billboard: true }));
    this.BindWorld(world);
    MakeBuildingPersist(this);
    // MakeChest AddTag("structure"), AddTag("chest"), MakeSnowCoveredPristine.
    this.addTag('structure');
    this.addTag('chest');
    MakeSnowCoveredPristine(this);
    const container = MakeBuildingContainer(this, PANDORAS_CHEST_ID, world);
    container.onopenfn = onopen;
    container.onclosefn = onclose;
    addComponent(this, 'inspectable', Inspectable);
    if (world.scheduler) {
      addComponent(this, 'hauntable', Hauntable, world.scheduler).SetHauntValue(HAUNT_TINY);
    }
    MakeSnowCovered(this);
    SetLunarHailBuildupAmountSmall(this);
    // pandora_master_postinit -> MakeRoseTarget_CreateFuel_IncreasedHorror.
    addComponent(this, 'roseinspectable', RoseInspectable);
  }
}

export function pandorasChestPrefabs(world: PrefabWorldContext) {
  const fn = () => new PandorasChestInstance(world);
  const { skins, onSpawned } = buildingPrefab(declaration, 'pandoras_chest', undefined, fn);
  return {
    [PANDORAS_CHEST_ID]: {
      fn,
      skins,
      // MakeSnowCoveredPristine's OverrideSymbol("snow", "snow", "snow") is snow.zip.
      assets: {
        animationArchive: declaration.archive,
        buildArchives: [declaration.archive, 'snow.zip'],
        bank: 'pandoras_chest',
      },
      onSpawned,
      minimapIcon: 'pandoraschest.png',
    },
  };
}
