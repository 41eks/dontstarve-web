import type { ItemEntity } from '@dontstarve-web/inventory';
import { PrefabDisplayGroup, SpriteResources, type PrefabDisplay } from '@dontstarve-web/display';
import { PointerRaycaster } from '../../stategraphs/src/pointerRaycaster';
import { Placer, type PlacerWorld } from '../../componets/src/placer';
import { declarePlacer } from './buildCursor';
import { createSpecPlacer, PLACER_ARCHIVE_OPTIONS } from './buildingPlacer';
import { addComponent } from './components';
import type { DeployPlacerMap } from './deployMap';
import { FARM_PLOW_ITEM_ID, FARM_PLOW_PLACER_ART } from './farm_plow';
import { gridplacerEntity, OnCanBuild, OnCannotBuild } from './gridplacer';
import { GROUND_ITEM_DEFINITIONS } from './groundItems';
import { createArchiveEntity, prefabInstance, type PrefabEntityManager, type PrefabInstance } from './prefabInstance';
import { isWallId, wallPlacer } from './walls';
import { batteryItemLinkedSkin, WINONA_BATTERY_LOW_PLACER } from './winona_battery_low';
import { WINONA_BATTERY_LOW_ITEM_ID } from './winona_battery_low_item';
import { spotlightItemLinkedSkin, WINONA_SPOTLIGHT_PLACER } from './winona_spotlight';
import { WINONA_SPOTLIGHT_ITEM_ID } from './winona_spotlight_item';
import { FENCE_ITEM_ID, fencePlacer, placerupdate } from './fence';
import type { WorldContext } from './worldContext';

type PlacerEntity = ReturnType<typeof createArchiveEntity<PrefabInstance>>;

interface DeployPlacerEntity extends PlacerEntity {
  /** tile_outline: the placer's entity:SetParent child, which it links. */
  readonly outline?: PlacerEntity;
  /** The displays of the entities a placer spec links, which are drawn under the placer's. */
  readonly linked?: readonly PrefabDisplay[];
}

/** playercontroller.lua deployplacer: follows the pointer while the active item is deployable. */
export class DeployPlacer {
  private readonly pointer: PointerRaycaster;
  private readonly ownsPointer: boolean;
  private readonly resources = new SpriteResources();
  private readonly stopUpdate: () => void;
  private readonly displays: PrefabDisplayGroup;
  private readonly map: DeployPlacerMap;
  private readonly ents: Pick<PrefabEntityManager<string, PrefabInstance>, 'track'>;
  private readonly getActiveItem: () => ItemEntity | null;
  /** TheInput's mouse point, TheCamera's heading and TheWorld.Map, which the placer component reads. */
  private readonly placerWorld: PlacerWorld;
  /** The player deploying: a deployable's restrictedtag asks for one of their tags. */
  private readonly player: WorldContext['player'];
  private item?: ItemEntity;
  private skinId?: string;
  private placer?: DeployPlacerEntity;
  private disposed = false;

  constructor(
    world: WorldContext,
    map: DeployPlacerMap,
    getActiveItem: () => ItemEntity | null,
    /** The world's Ents: a placer is an entity there, so its onupdatetransform can query TheSim. */
    ents: Pick<PrefabEntityManager<string, PrefabInstance>, 'track'>,
  ) {
    const { scene } = world;
    this.player = world.player;
    this.displays = new PrefabDisplayGroup(scene);
    this.map = map;
    this.ents = ents;
    this.getActiveItem = getActiveItem;
    this.ownsPointer = !world.mouseActions?.pointer;
    this.pointer = world.mouseActions?.pointer ?? new PointerRaycaster(world);
    this.placerWorld = {
      TheInput: { GetWorldPosition: () => this.pointer.groundPoint() },
      TheCamera: { GetHeading: () => map.GetCameraHeading?.() ?? 0 },
      Map: { GetTileCenterPoint: pt => map.tileCenter(pt) },
    };
    this.stopUpdate = world.registerFrameTask?.(dt => this.update(dt)) ?? (() => {});
  }

  update(dt = 0): void {
    if (this.disposed) {
      return;
    }
    const active = this.getActiveItem();
    const item = active && !active.isRemoved && active.components.deployable ? active : undefined;
    if (item !== this.item || item?.skinId !== this.skinId) {
      this.item = item;
      this.skinId = item?.skinId;
      this.release();
      // inventoryitem_replica.lua GetDeployPlacerName.
      const placer = item ? this.createPlacer(item) : undefined;
      if (item && placer) {
        this.ents.track(placer.instance);
        this.displays.mount(placer.display);
        if (placer.outline) {
          this.ents.track(placer.outline.instance);
          this.displays.mount(placer.outline.display);
        }
        this.startPlacement(placer, item);
      }
      this.placer = placer;
    }
    const placer = this.placer;
    if (!placer || !item) {
      return;
    }
    this.displays.update(dt);
    placer.instance.components.placer?.OnUpdate(dt);
    if (placer.outline) {
      // tile_outline is the placer's entity:SetParent child: it stands where the placer does.
      placer.outline.instance.copyPosition(placer.instance.position);
    }
  }

  private createPlacer(item: ItemEntity): DeployPlacerEntity | undefined {
    if (item.components.deployable?.usegridplacer) {
      return this.createGridPlacer();
    }
    if (item.prefab === FARM_PLOW_ITEM_ID) {
      return this.createPlowPlacer();
    }
    if (item.prefab === WINONA_SPOTLIGHT_ITEM_ID) {
      const entity = createSpecPlacer(
        `${item.prefab}_placer`,
        WINONA_SPOTLIGHT_PLACER,
        this.resources,
        this.placerWorld,
        spotlightItemLinkedSkin(item.skinId),
      );
      this.tagPlacer(entity.instance);
      return entity;
    }
    if (item.prefab === WINONA_BATTERY_LOW_ITEM_ID) {
      const entity = createSpecPlacer(
        `${item.prefab}_placer`,
        WINONA_BATTERY_LOW_PLACER,
        this.resources,
        this.placerWorld,
        batteryItemLinkedSkin(item.skinId),
      );
      this.tagPlacer(entity.instance);
      return entity;
    }
    if (item.components.deployable?.mode === 'WALL') {
      return this.createWallPlacer(item);
    }
    return this.createPlantPlacer(item);
  }

  /**
   * playercontroller.lua: SetBuilder(self.inst, nil, placer_item), the item's testfn and placer:OnUpdate(0) so that its
   * position is accurate on the first frame.
   */
  private startPlacement(entity: DeployPlacerEntity, item: ItemEntity): void {
    const placer = entity.instance.components.placer!;
    placer.SetBuilder(undefined, undefined, item);
    placer.testfn = pt => [
      !item.isRemoved && (item.components.deployable?.CanDeploy(pt, this.map, prefabInstance(this.player)) ?? false),
      // The pointer off the ground blocks the placer, as the HUD under the mouse does.
      this.pointer.groundPoint() === undefined,
    ];
    placer.OnUpdate(0);
  }

  /** gridplacer.lua fn: snap_to_tile, shown and tinted by its own oncanbuild / oncannotbuild. */
  private createGridPlacer(): DeployPlacerEntity {
    const entity = gridplacerEntity(
      'gridplacer',
      this.resources,
      { colour: [1, 1, 1], instancedAnimations: 'all' },
      'TurfGridPlacer',
    );
    const { instance } = entity;
    this.tagPlacer(instance);
    instance.sprite.setMeshOrder(-0.5);
    const placer = addComponent(instance, 'placer', Placer<PrefabInstance>, this.placerWorld);
    // Not ported: hide_inv_icon = false; the inventory icon events are not ported.
    placer.snap_to_tile = true;
    placer.oncanbuild = OnCanBuild;
    placer.oncannotbuild = OnCannotBuild;
    return entity;
  }

  /** farm_plow.lua placer_fn: snap_to_tile, with the tile_outline linked. */
  private createPlowPlacer(): DeployPlacerEntity {
    const { animation, ...art } = FARM_PLOW_PLACER_ART;
    // Placers own private translucent material copies, tinted only for themselves, drawn by the shared batches.
    const entity = createArchiveEntity<PrefabInstance>(
      'farm_plow_item_placer',
      this.resources.archive(art, PLACER_ARCHIVE_OPTIONS),
      { name: animation, billboard: true },
      'FarmPlowPlacer',
    );
    declarePlacer(entity.instance);
    this.tagPlacer(entity.instance);
    const placer = addComponent(entity.instance, 'placer', Placer<PrefabInstance>, this.placerWorld);
    placer.snap_to_tile = true;
    // inst.outline = SpawnPrefab("tile_outline"); inst.outline.entity:SetParent(inst.entity)
    const outline = gridplacerEntity('tile_outline', this.resources, PLACER_ARCHIVE_OPTIONS, 'FarmPlowTileOutline');
    this.tagPlacer(outline.instance);
    placer.LinkEntity(outline.instance);
    return { ...entity, outline };
  }

  /** MakePlacer(..., metersnap): the wall grid; the fence also turns against the camera and fixes up its facing. */
  private createWallPlacer(item: ItemEntity): DeployPlacerEntity | undefined {
    const fence = item.prefab === FENCE_ITEM_ID ? fencePlacer(this.map.GetCameraHeading?.() ?? 0) : undefined;
    const spec = fence ?? (isWallId(item.prefab) ? wallPlacer(item.prefab) : undefined);
    if (!spec) {
      return undefined;
    }
    const art = spec.art(this.resources, item.skinId);
    const entity = createArchiveEntity<PrefabInstance>(
      `${item.prefab}_placer`,
      this.resources.archive(art.archive, PLACER_ARCHIVE_OPTIONS),
      { name: spec.animation, billboard: true },
      `${spec.name}Placer`,
      placer => art.initialize?.(placer),
    );
    declarePlacer(entity.instance);
    this.tagPlacer(entity.instance);
    const placer = addComponent(entity.instance, 'placer', Placer<PrefabInstance>, this.placerWorld);
    placer.snap_to_meters = true;
    if (fence) {
      // fence.lua MakeWallPlacer: fixedcameraoffset 0 and onupdatetransform = placerupdate.
      placer.fixedcameraoffset = 0;
      placer.onupdatetransform = placerupdate;
    }
    return entity;
  }

  /** MakePlacer(name, bank, build, anim[, onground]) in the item's skin, drawn by the shared batches. */
  private createPlantPlacer(item: ItemEntity): DeployPlacerEntity | undefined {
    const definition = item.components.deployable?.placer;
    if (!definition) {
      return undefined;
    }
    const skins = GROUND_ITEM_DEFINITIONS[item.prefab].skinArchives;
    if (item.skinId !== undefined && !skins[item.skinId]) {
      throw new Error(`Unsupported ${item.prefab} skin: ${item.skinId}`);
    }
    const entity = createArchiveEntity<PrefabInstance>(
      `${item.prefab}_placer`,
      this.resources.archive(
        {
          animationArchive: definition.animationArchive ?? `${definition.bank}.zip`,
          buildArchives: [`${definition.build}.zip`],
          bank: definition.bank,
        },
        PLACER_ARCHIVE_OPTIONS,
      ),
      { name: definition.animation, billboard: !definition.ground },
      'PlantPlacer',
      placer => {
        if (item.skinId === undefined) {
          return;
        }
        placer.skinId = item.skinId;
        const { baseSymbols } = definition;
        placer.sprite.setSkinSource({
          art: this.resources.archives,
          archives: skins,
          ...(baseSymbols ? { baseSymbols } : {}),
        });
      },
    );
    const { instance } = entity;
    declarePlacer(instance);
    this.tagPlacer(instance);
    if (definition.ground) {
      // MakePlacer(..., onground): SetOrientation(ANIM_ORIENTATION.OnGround), on the layer its postinit_fn sets.
      instance.sprite.setGround(0);
      instance.sprite.setMeshOrder(definition.ground.meshOrder);
      instance.sprite.setDepthOffset(definition.ground.depthOffset);
    }
    // MakePlacer: inst:AddComponent("placer"); a plant placer neither snaps nor turns.
    addComponent(instance, 'placer', Placer<PrefabInstance>, this.placerWorld);
    return entity;
  }

  /** FX keeps the tracked placer out of the deploy point tests its own testfn runs (map.lua DEPLOY_IGNORE_TAGS). */
  private tagPlacer(instance: PrefabInstance): void {
    instance.addTag('FX');
  }

  private release(): void {
    const placer = this.placer;
    for (const entity of placer ? [placer, ...(placer.outline ? [placer.outline] : [])] : []) {
      entity.instance.remove();
      entity.display.dispose();
    }
    placer?.linked?.forEach(display => display.dispose());
    this.placer = undefined;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stopUpdate();
    if (this.ownsPointer) {
      this.pointer.dispose();
    }
    this.release();
    this.displays.dispose();
    this.resources.dispose();
  }
}
