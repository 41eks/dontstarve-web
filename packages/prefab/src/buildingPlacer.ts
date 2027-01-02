import type { ReadonlyVector3 } from './transform';
import { PrefabDisplayGroup, SpriteResources, SpriteState, type PrefabDisplay } from '@dontstarve-web/display';
import { PointerRaycaster } from '@dontstarve-web/stategraphs/pointerRaycaster';
import type { MouseControlPointer, PlayerPlacement } from '@dontstarve-web/stategraphs';
import { bindActionCancellation } from '@dontstarve-web/stategraphs/actionEvents';
import { createSignal } from '@dontstarve-web/signals';
import * as THREE from 'three';
import { Placer, type PlacerWorld } from '../../componets/src/placer';
import { BuildCursor, declarePlacer } from './buildCursor';
import { addComponent } from './components';
import { createArchiveEntity, PrefabInstance, prefabInstance, type PrefabEntityManager } from './prefabInstance';
import type { WorldContext } from './worldContext';

/** The shared archive a placer draws: its bank, build and animation archives. */
export type PlacerArchive = Parameters<SpriteResources['archive']>[0];
/** prefabutil.lua MakePlacer(name, bank, build, anim): what a build's placer draws. */
export interface PlacerArt {
  readonly archive: PlacerArchive;
  initialize?(entity: PrefabInstance): void;
}

export type LinkedPlacerSpec = Pick<
  BuildingPlacerSpec,
  'animation' | 'art' | 'scale' | 'animScale' | 'onground' | 'facing'
>;

export interface BuildingPlacerSpec {
  readonly buildLabel: string;
  /** The display's name for the placer's sprites. */
  readonly name: string;
  readonly animation: string;
  /**
   * The art it draws and the appearance its entity declares before the first draw: a shared `archive`, drawn by the
   * instanced batches.
   */
  art(resources: SpriteResources, skinId?: string): PlacerArt;
  /** MakePlacer's fixedcameraoffset: degrees, or a table `{ offset, nearestangle }`. */
  readonly fixedcameraoffset?: number | { readonly offset: number; readonly nearestangle: number };
  /** MakePlacer's facing: Transform:SetFourFaced / SetSixFaced / SetEightFaced; a linked entity's fn also sets two. */
  readonly facing?: 'two' | 'four' | 'six' | 'eight';
  /** MakePlacer's onground: AnimState:SetOrientation(ANIM_ORIENTATION.OnGround). */
  readonly onground?: boolean;
  /** MakePlacer's scale: Transform:SetScale. */
  readonly scale?: number;
  /** A postinit_fn's AnimState:SetScale, which leaves the linked entities their own size. */
  readonly animScale?: number;
  /** A postinit_fn's inst.deployhelper_key. */
  readonly deployhelper_key?: string;
  /** A postinit_fn's other entities: SetParent(inst.entity), then placer:LinkEntity. They take the selected skin. */
  readonly linked?: readonly LinkedPlacerSpec[];
}

/** The Transform method of each MakePlacer `facing`. */
const SET_FACED = { two: 'SetTwoFaced', four: 'SetFourFaced', six: 'SetSixFaced', eight: 'SetEightFaced' } as const;

/** A linked entity shows while its placer does. */
const LINKED_SHOWN = createSignal(true);

/** This project draws placers translucent; MakePlacer itself only sets SetLightOverride(1). */
const PLACER_OPACITY = 0.65;
/**
 * A placer's archive art: private translucent materials, with every clip drawn by its resources' shared batches, since
 * MakePlacer loops its one clip and a placer changes only its bank (SetBank), skin and tint.
 */
export const PLACER_ARCHIVE_OPTIONS = {
  opacity: PLACER_OPACITY,
  colour: [1, 1, 1],
  instancedAnimations: 'all',
} as const;

/** MakePlacer's scale and onground, and a postinit_fn's AnimState:SetScale. */
function declareShape(
  entity: PrefabInstance,
  { scale, animScale, onground }: Pick<BuildingPlacerSpec, 'scale' | 'animScale' | 'onground'>,
): void {
  if (scale !== undefined) {
    entity.setScale(scale);
  }
  if (animScale !== undefined) {
    entity.AnimState.SetScale(animScale, animScale);
  }
  if (onground) {
    entity.sprite.setGround(0);
    entity.sprite.setMeshOrder(-0.5);
  }
}

/** A placer entity made from its spec, and the displays of the entities linked to it. */
export interface SpecPlacer {
  readonly instance: PrefabInstance;
  readonly display: PrefabDisplay;
  readonly linked: readonly PrefabDisplay[];
}

/** One entity a placer draws: MakePlacer's PlayAnimation(anim, true) with the shared placer declarations. */
function createSpecEntity(
  prefab: string,
  spec: LinkedPlacerSpec,
  sprites: SpriteResources,
  skinId: string | undefined,
  name: string,
  parent?: PrefabInstance,
): { instance: PrefabInstance; display: PrefabDisplay } {
  const art = spec.art(sprites, skinId);
  const clip = { name: spec.animation, billboard: !spec.onground, ...(parent ? { held: true } : {}) };
  // Transform:SetFourFaced() and the like make it a faced inst, at rotation 0 until it turns.
  const instance = new PrefabInstance(prefab, new SpriteState(clip), undefined, parent?.status);
  if (spec.facing) {
    instance[SET_FACED[spec.facing]]();
  }
  return createArchiveEntity(
    prefab,
    sprites.archive(art.archive, { ...PLACER_ARCHIVE_OPTIONS, ...(parent ? { dynamicParent: true } : {}) }),
    { ...clip, instance },
    name,
    entity => {
      art.initialize?.(entity);
      declarePlacer(entity);
      entity.sprite.setOpacity(PLACER_OPACITY);
      declareShape(entity, spec);
    },
  );
}

/** prefabutil.lua MakePlacer from `spec`, drawn from the art's pivot, as the building it places is. */
export function createSpecPlacer(
  prefab: string,
  spec: BuildingPlacerSpec,
  sprites: SpriteResources,
  placerWorld: PlacerWorld,
  skinId?: string,
): SpecPlacer {
  const { instance, display } = createSpecEntity(prefab, spec, sprites, skinId, `${spec.name}Placer`);
  instance.deployhelper_key = spec.deployhelper_key;
  // MakePlacer: inst:AddComponent("placer"); no ported building's placer snaps or offsets.
  const placer = addComponent(instance, 'placer', Placer<PrefabInstance>, placerWorld);
  const { fixedcameraoffset } = spec;
  if (typeof fixedcameraoffset === 'object') {
    placer.fixedcameraoffset_nearestangle = fixedcameraoffset.nearestangle;
    placer.fixedcameraoffset = fixedcameraoffset.offset;
  } else {
    placer.fixedcameraoffset = fixedcameraoffset;
  }
  // The linked entities, drawn as the placer's children: they move, show and hide with it, and take its tint.
  const linked = (spec.linked ?? []).map((link, i) => {
    const child = createSpecEntity(prefab, link, sprites, skinId, `${prefab}Linked`, instance);
    instance.AddChild(child.instance);
    instance.sprite.attachFx(`linked${i}`, {
      sprite: child.instance.sprite,
      display: child.display,
      active: LINKED_SHOWN,
      sortLayer: link.onground ? 0 : 2,
    });
    placer.LinkEntity(child.instance);
    return child.display;
  });
  return { instance, display, linked };
}

/**
 * The build flow, apart from the buildings it makes: a separate `<name>_placer` entity that only declares its clip, light
 * override, opacity and whether it is shown. Its display draws it and the builder handles the build request.
 */
export class BuildingPlacer<BuildId extends string> implements PlayerPlacement {
  private disposed = false;
  private readonly specs: (buildId: BuildId) => BuildingPlacerSpec;
  private readonly canBuildAtPoint: (recipe: BuildId, point: ReadonlyVector3, skin?: string) => boolean;
  private readonly actionEvents: WorldContext['actionEvents'];
  private readonly stopActionEvents: () => void;
  private readonly ownsPointer: boolean;
  private readonly player: THREE.Object3D;
  private readonly pointer: PointerRaycaster;
  private readonly cursor: BuildCursor;
  private readonly displays: PrefabDisplayGroup;
  /** Placers are made translucent through their materials, so they draw from resources apart from the buildings'. */
  private readonly sprites = new SpriteResources();
  private readonly ents?: Pick<PrefabEntityManager<string, PrefabInstance>, 'track'>;
  /** TheInput's mouse point and TheCamera's heading, which the placer component reads. */
  private readonly placerWorld: PlacerWorld;
  private placer?: {
    buildId: BuildId;
    skinId?: string;
    instance: PrefabInstance;
    display: PrefabDisplay;
    linked: readonly PrefabDisplay[];
  };

  constructor(
    world: WorldContext,
    specs: (buildId: BuildId) => BuildingPlacerSpec,
    canBuildAtPoint: (recipe: BuildId, point: ReadonlyVector3, skin?: string) => boolean,
    /** The world's Ents: a placer is an entity there, so its placerupdate can query TheSim. */
    ents?: Pick<PrefabEntityManager<string, PrefabInstance>, 'track'>,
  ) {
    this.ents = ents;
    this.specs = specs;
    this.canBuildAtPoint = canBuildAtPoint;
    this.actionEvents = world.actionEvents;
    this.stopActionEvents = bindActionCancellation(
      world,
      this,
      () => this.cancel(),
      reason => reason === 'emote',
    );
    this.player = world.player;
    this.displays = new PrefabDisplayGroup(world.scene);
    this.ownsPointer = !world.mouseActions?.pointer;
    this.pointer = world.mouseActions?.pointer ?? new PointerRaycaster(world);
    this.cursor = new BuildCursor(world, this.pointer);
    const { cameraHeading } = world;
    this.placerWorld = {
      TheInput: { GetWorldPosition: () => this.pointer.groundPoint() },
      TheCamera: { GetHeading: () => cameraHeading.value },
    };
  }

  get active(): boolean {
    return this.placer !== undefined;
  }

  /** Shows the placer at once; its display draws the preview when its art has loaded. */
  begin(buildId: BuildId, skinId?: string): void {
    if (this.disposed) {
      throw new Error('Placement has been disposed');
    }
    if (this.placer) {
      return;
    }
    const spec = this.specs(buildId);
    const { instance, display, linked } = createSpecPlacer(
      `${buildId}_placer`,
      spec,
      this.sprites,
      this.placerWorld,
      skinId,
    );
    this.ents?.track(instance);
    this.displays.mount(display);
    const placer = instance.components.placer!;
    // playercontroller.lua StartBuildPlacementMode: SetBuilder(self.inst, recipe) and the builder's testfn.
    placer.SetBuilder(prefabInstance(this.player), { name: buildId }, undefined);
    placer.testfn = pt => [
      this.canBuildAtPoint(buildId, pt, skinId),
      // The pointer off the ground blocks the placer, as the HUD under the mouse does.
      this.pointer.groundPoint() === undefined,
    ];
    this.actionEvents?.emit('action:begin', { owner: this, action: 'BUILD' });
    this.cursor.show(`: 建造 ${spec.buildLabel}`, 'left');
    this.placer = { buildId, skinId, instance, display, linked };
    // placer:OnUpdate(0) so that its position is accurate on the first frame.
    this.followPointer();
  }

  /** Cancel only the placer; its display stops any load it started. The buffered build stays in inventory. */
  cancel(): void {
    if (this.placer) {
      this.placer.instance.remove();
      this.placer.linked.forEach(display => display.dispose());
      this.placer.display.dispose();
    }
    this.placer = undefined;
    this.cursor.hide();
  }

  /** The display advances the placer's clip, and the placer follows the pointer. */
  update(dt: number): void {
    this.displays.update(dt);
    this.followPointer(dt);
  }

  /** The cursor label follows the pointer, and the placer component its world point. */
  private followPointer(dt = 0): void {
    this.cursor.update();
    this.placer?.instance.components.placer?.OnUpdate(dt);
  }

  /** The placer's sprite and its ground-contact point for depth sorting. */
  get renderEntities() {
    const model = this.placer?.display.model;
    return model?.visible ? [{ object: model, footPosition: model.position, cameraDepth: 0, sortLayer: 1 }] : [];
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stopActionEvents();
    if (this.ownsPointer) {
      this.pointer.dispose();
    }
    this.cancel();
    this.displays.dispose();
    this.sprites.dispose();
  }

  /** playercontroller.lua OnLeftClick: the placer's can_build, position and rotation after this pointer's update. */
  getPlacement(pointer: MouseControlPointer): ReturnType<PlayerPlacement['getPlacement']> {
    const placer = this.placer;
    if (!placer) {
      return undefined;
    }
    this.pointer.trackPointer(pointer);
    this.followPointer();
    const component = placer.instance.components.placer;
    if (!component || component.mouse_blocked) {
      return undefined;
    }
    return {
      recipe: placer.buildId,
      point: placer.instance.position.clone(),
      rotation: placer.instance.rotation,
      skin: placer.skinId,
      canBuild: component.can_build,
    };
  }
}
