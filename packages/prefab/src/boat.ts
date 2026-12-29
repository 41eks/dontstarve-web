import * as THREE from 'three';
import { backgroundMeshOrder } from './animSortOrder';
import { DestroyObjectsOnPlatform } from './walkablePlatformMap';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { createSignal, readonlySignal } from '@dontstarve-web/signals';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { BoatDrifter } from '../../componets/src/boatdrifter';
import { BoatPhysics } from '../../componets/src/boatphysics';
import { BoatRing, BoatRingData } from '../../componets/src/boatring';
import { BoatTrail, Reticule } from '../../componets/src/boatSignatures';
import { NetBool } from '../../componets/src/netbool';
import { HealthSyncer } from '../../componets/src/healthsyncer';
import { Deployable, type DeployMap } from '../../componets/src/deployable';
import { Fuel } from '../../componets/src/fuel';
import { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Hull } from '../../componets/src/hull';
import { HullHealth } from '../../componets/src/hullhealth';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { Repairable } from '../../componets/src/repairable';
import { SavedRotation } from '../../componets/src/savedrotation';
import { WalkablePlatform, type WalkablePlatformManager } from '../../componets/src/walkableplatform';
import { WaterPhysics } from '../../componets/src/waterphysics';
import { BoatStateGraph, type BoatStateInst } from '../../stategraphs/src/SGboat';
import { WalkingPlankStateGraph, type WalkingPlankStateInst } from '../../stategraphs/src/SGwalkingplank';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import {
  BOAT_CONFIG as CONFIG,
  type OnLoadPostPass as OnLoadPostPassSignature,
  type wood_fn as WoodFn,
} from './generated/boat.schema';
import { GROUND_ITEM_DEFINITIONS, groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld, SpawnGroundItem } from './groundPrefab';
import { createArchiveEntity, PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEmitter } from './soundEmitter';
import type { PhysicsState } from '../../componets/src/physicsState';
import { MakeHauntableLaunch } from './standardcomponents';
import { WORLD_SCALE } from './tile';
import { TheSim } from './TheSim';

export const BOAT_ID = CONFIG.prefab;
export const BOAT_SKINS = Object.keys(CONFIG.skins) as (keyof typeof CONFIG.skins)[];
/** prefabskin.lua's walkingplank skins, which a deployed or loaded boat reskins its plank to. */
export const BOAT_PLANK_SKINS = Object.keys(CONFIG.plank.skins) as (keyof typeof CONFIG.plank.skins)[];
export const BOAT_ARCHIVES = [CONFIG.archive, CONFIG.plank.archive, CONFIG.plank.buildArchive] as const;
export const BOAT_MAX_HEALTH = CONFIG.maxHealth;

const FRAME_RATE = 30;
/** Each clip's length in seconds: the logical AnimState sends animover after it, as the engine does on the game clock. */
const lengths = (clips: Readonly<Record<string, { readonly name: string; readonly frames: number }>>) =>
  new Map(Object.values(clips).map(({ name, frames }) => [name, frames / FRAME_RATE]));
const BOAT_LENGTHS = lengths(CONFIG.clips);
const PLANK_LENGTHS = lengths(CONFIG.plank.clips);

/**
 * LAYER_BELOW_GROUND with ANIM_SORT_ORDER_BELOW_GROUND.BOAT_LIP: after the ocean's clear colour (-1.76) and the
 * UNDERWATER sort (-1.755), before its translucent surface (-1.75), so the surface tints the lip and turf covers it.
 */
export const BOAT_LIP_MESH_ORDER = -1.753;
/** LAYER_WORLD_BACKGROUND: above LAYER_BACKGROUND and under the depth-sorted world. */
export const WORLD_BACKGROUND_MESH_ORDER = -0.4;
const SHOWN = readonlySignal(createSignal(true));

export interface BoatWorld {
  /** sinkloot's SpawnFragment("boards"). */
  readonly spawnGroundItem: SpawnGroundItem;
  /** TheWorld.components.walkableplatformmanager. */
  readonly walkableplatformmanager: WalkablePlatformManager;
  /** TheCamera, which a collision shakes for the players aboard. */
  readonly followCamera?: {
    shakeFullAt(position: THREE.Vector3, duration: number, speed: number, scale: number, maxDistance: number): void;
  };
}

/** walkingplank.lua MakeWalkingPlank("walkingplank", "boat_plank_build")'s inst, driven by SGwalkingplank. */
export class WalkingPlankInstance extends PrefabInstance implements WalkingPlankStateInst {
  declare readonly components: PrefabInstance['components'] & {
    lootdropper: LootDropper;
    inspectable: Inspectable;
    hauntable: Hauntable;
  };
  declare sg: ReturnType<typeof WalkingPlankStateGraph>;
  /** The engine's AnimState as it plays on the game clock. */
  declare animstate: AnimPlayback;
}

/** boat.lua wood_fn's inst, driven by SGboat. */
export class BoatInstance extends PrefabInstance implements BoatStateInst {
  declare readonly components: PrefabInstance['components'] & {
    walkableplatform: WalkablePlatform;
    healthsyncer: HealthSyncer;
    waterphysics: WaterPhysics;
    reticule: Reticule;
    boattrail: BoatTrail;
    boatringdata: BoatRingData;
    hull: Hull;
    repairable: Repairable;
    boatring: BoatRing<PrefabInstance>;
    hullhealth: HullHealth;
    boatphysics: BoatPhysics;
    boatdrifter: BoatDrifter;
    savedrotation: SavedRotation;
    health: Health;
  };
  declare sg: ReturnType<typeof BoatStateGraph>;
  declare SoundEmitter: SoundEmitter;
  /** The engine's AnimState as it plays on the game clock: SGboat's animover reads it. */
  declare animstate: AnimPlayback;
  walksound?: string;
  /** Lua 433. */
  readonly doplatformcamerazoom = new NetBool(this, 'doplatformcamerazoomdirty');
  item_collision_prefab?: string;
  /** create_master_pst: no fire is ported, so it stays 0 and sinkloot's fragments never ignite. */
  activefires = 0;
  boat_crackle?: string;
  sounds = CONFIG.sounds;
  scrapbook_anim?: string;
  postsinkfn?: () => void;

  // conventions-allow instance-method: SGboat's SpawnPrefab(inst.boat_crackle).
  SpawnCrackle(): void {
    // fx_boat_crackle is not ported, so nothing spawns.
  }

  /** inst.StartBoatPhysics / inst.StopBoatPhysics, which boatdrifter calls; the prefab's fn sets them. */
  declare StartBoatPhysics: () => void;
  declare StopBoatPhysics: () => void;

  /** inst.sinkloot: create_master_pst's empty_loot_function until wood_fn sets its own. */
  declare sinkloot: () => void;
}

/** Lua 335-339. Not ported: OnPhysicsSleep, which stops a boat without physics from updating; it stands still. */
function StopBoatPhysics(inst: BoatInstance): void {
  inst.physics.SetDontRemoveOnSleep(false);
}

/** Lua 341-343: a boat that moves keeps its physics out of range. */
function StartBoatPhysics(inst: BoatInstance): void {
  inst.physics.SetDontRemoveOnSleep(true);
}

const empty_loot_function = () => undefined;

/** ShakeAllCamerasOnPlatform(CAMERASHAKE.FULL, ...): the camera of each player on the platform shakes. */
function ShakeAllCamerasOnPlatform(
  { followCamera }: BoatWorld,
  platform: PrefabInstance,
  duration: number,
  speed: number,
  scale: number,
): void {
  for (const v of (platform as BoatInstance).components.walkableplatform.GetEntitiesOnPlatform()) {
    if (v.hasTag('player')) {
      followCamera?.shakeFullAt(v.getPosition(), duration, speed, scale, 1);
    }
  }
}

/** create_common_pre / create_master_pst's Physics: the boat's cylinder. */
function makeBoatPhysics(inst: BoatInstance): PhysicsState {
  const { mass, friction, damping, group, mask, radius, height } = CONFIG.physics;
  const phys = inst.physics;
  phys.SetMass(mass);
  phys.SetFriction(friction);
  phys.SetDamping(damping);
  phys.SetCollisionGroup(group);
  phys.SetCollisionMask(...mask);
  phys.SetCylinder(radius, height);
  // create_master_pst and create_common_pre: Physics:SetDontRemoveOnSleep(true).
  phys.SetDontRemoveOnSleep(true);
  return phys;
}

interface GroundLayering {
  readonly layer: string;
  readonly sortOrder: number;
  readonly finalOffset: number;
}

/** The mesh order and depth offset of ground art on the layer and sort order the source's SetLayer / SetSortOrder set. */
function groundLayering({ layer, sortOrder, finalOffset }: GroundLayering) {
  return {
    meshOrder:
      layer === 'LAYER_BELOW_GROUND'
        ? BOAT_LIP_MESH_ORDER
        : layer === 'LAYER_WORLD_BACKGROUND'
          ? WORLD_BACKGROUND_MESH_ORDER
          : backgroundMeshOrder(sortOrder),
    depthOffset: finalOffset > 0,
  };
}

/** OnGround / OnGroundFixed art on a layer, as the source's SetOrientation, SetLayer and SetSortOrder declare it. */
function SetGroundLayering(inst: PrefabInstance, layering: GroundLayering): void {
  const { meshOrder, depthOffset } = groundLayering(layering);
  inst.sprite.setGround(0);
  inst.sprite.setMeshOrder(meshOrder);
  inst.sprite.setDepthOffset(depthOffset);
}

/** boatlip.lua commonfn("boat_01", "boat_test"): the hull's rim below the water, tinted by the ocean. */
function boatlip(owner: BoatInstance, sprites: SpriteResources) {
  const lip = CONFIG.lip;
  const clip = lip.clips[lip.clip].name;
  const source = sprites.archive({
    animationArchive: CONFIG.archive,
    bank: CONFIG.bank,
    buildArchives: [CONFIG.archive],
  });
  const instance = new PrefabInstance(lip.prefab, new SpriteState({ name: clip }), undefined, owner.status);
  return createArchiveEntity(lip.prefab, source, { name: clip, instance }, lip.prefab, inst => {
    for (const tag of lip.tags) {
      inst.addTag(tag);
    }
    inst.AnimState.PlayAnimation(clip, lip.loop);
    SetGroundLayering(inst, lip);
    inst.AnimState.SetOceanBlendParams(lip.oceanBlend);
    // SetInheritsSortKey(false): the lip keeps its own layer instead of sorting with the boat.
    inst.setRotation(lip.rotation);
    inst.persists = lip.persists;
  });
}

/** walkingplank.lua MakeWalkingPlank("walkingplank", "boat_plank_build")'s fn. */
function walkingplank(owner: BoatInstance, sprites: SpriteResources) {
  const plank = CONFIG.plank;
  const source = sprites.archive({
    animationArchive: plank.archive,
    bank: plank.bank,
    buildArchives: [plank.buildArchive],
  });
  const first = plank.clips[plank.states.retracted.clip].name;
  const instance = new WalkingPlankInstance(plank.prefab, new SpriteState({ name: first }), undefined, owner.status);
  return createArchiveEntity(plank.prefab, source, { name: first, instance }, plank.prefab, inst => {
    inst.AddSoundEmitter();
    inst.animstate = new AnimPlayback(PLANK_LENGTHS, event => inst.PushEvent(event));
    inst.AnimState.BindPlayback(inst.animstate);
    inst.onRemove(() => inst.animstate.dispose());
    for (const tag of plank.tags) {
      inst.addTag(tag);
    }
    inst.SetStateGraph(inst => WalkingPlankStateGraph(inst));
    // prefabskin.lua walkingplank_init_fn: SetSkin(build_name, "boat_plank_build"), applied by TheSim:ReskinEntity.
    inst.sprite.setSkinSource({ art: sprites.archives, archives: plank.skins });
    SetGroundLayering(inst, plank);
    inst.persists = plank.persists;
    // The loot comes from the uncraftable recipe; nothing destroys the plank here.
    addComponent(inst, 'lootdropper', LootDropper, () => undefined);
    addComponent(inst, 'inspectable', Inspectable);
    // walkingplank: Extend / Retract / Mount / AbandonShip are not ported.
    addComponent(inst, 'hauntable', Hauntable).SetHauntValue(plank.hauntValue);
  });
}

/** OnLoadPostPass: bumpers on the boat join its ring and turn with it. */
const OnLoadPostPass: OnLoadPostPassSignature = inst => {
  const boatring = inst.components.boatring;
  if (!boatring) {
    return;
  }
  // If cannons and bumpers are on a boat, we need to rotate them to account for the boat's rotation
  const position = inst.getPosition();
  for (const bumper of TheSim.FindEntities(position.x, position.y, position.z, boatring.GetRadius() * WORLD_SCALE, [
    'boatbumper',
  ])) {
    // Add to boat bumper list for future reference
    boatring.AddBumper(bumper);
    const bumperpos = bumper.getPosition();
    // GetAngleFromBoat(inst, x, z) / DEGREES
    const angle = THREE.MathUtils.radToDeg(Math.atan2(bumperpos.z - position.z, bumperpos.x - position.x));
    // Need to further rotate the bumpers to account for the boat's rotation
    bumper.setRotation(-angle + 90);
  }
};

/** SpawnFragment(lp, "boards", x, 0, z, ignite): a burnable fragment would ignite, which no fire here does. */
function SpawnFragment(world: BoatWorld, lp: THREE.Vector3, offset_x: number, offset_z: number): void {
  const prefab = CONFIG.sink.prefab;
  world.spawnGroundItem(
    { ...GROUND_ITEM_DEFINITIONS[prefab], itemId: prefab, count: 1 },
    new THREE.Vector3(lp.x + offset_x * WORLD_SCALE, lp.y, lp.z + offset_z * WORLD_SCALE),
  );
}

function wood_fn(world: BoatWorld, sprites: SpriteResources): ReturnType<WoodFn> {
  const idle = CONFIG.clips[CONFIG.states.idle.clip].name;
  const inst = new BoatInstance(CONFIG.prefab, new SpriteState({ name: idle }));
  // Lua 588-589.
  inst.StopBoatPhysics = () => StopBoatPhysics(inst);
  inst.StartBoatPhysics = () => StartBoatPhysics(inst);
  // create_common_pre: SetBank / SetBuild are the definition's assets, MiniMapEntity:SetIcon its minimapIcon.
  inst.AddSoundEmitter();
  inst.animstate = new AnimPlayback(BOAT_LENGTHS, event => inst.PushEvent(event));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  SetGroundLayering(inst, CONFIG);
  inst.scrapbook_anim = CONFIG.scrapbookAnim;

  const walkableplatform = addComponent(inst, 'walkableplatform', WalkablePlatform, world.walkableplatformmanager, () =>
    DestroyObjectsOnPlatform(inst),
  );
  walkableplatform.platform_radius = CONFIG.radius;
  addComponent(inst, 'healthsyncer', HealthSyncer).max_health = CONFIG.maxHealth;
  addComponent(inst, 'waterphysics', WaterPhysics).restitution = 0.75;
  const reticule = addComponent(inst, 'reticule', Reticule);
  reticule.ispassableatallpoints = true;
  addComponent(inst, 'boattrail', BoatTrail);
  const boatringdata = addComponent(inst, 'boatringdata', BoatRingData);
  boatringdata.SetRadius(CONFIG.boatRingData.radius);
  boatringdata.SetNumSegments(CONFIG.boatRingData.segments);

  inst.walksound = CONFIG.walksound;
  walkableplatform.player_collision_prefab = CONFIG.playerCollisionPrefab;

  // create_master_pst. The boat_item_collision child is physics only and not ported.
  inst.item_collision_prefab = CONFIG.itemCollisionPrefab;
  const hull = addComponent(inst, 'hull', Hull);
  hull.SetRadius(CONFIG.radius);

  const lip = boatlip(inst, sprites);
  hull.SetBoatLip(lip.instance, CONFIG.lip.scale);
  inst.sprite.attachFx(CONFIG.lip.prefab, {
    sprite: lip.instance.sprite,
    display: lip.display,
    active: SHOWN,
    background: true,
    sortLayer: 0,
  });
  inst.onRemove(() => inst.sprite.detachFx(CONFIG.lip.prefab));

  const plank = walkingplank(inst, sprites);
  const [plankX, plankZ] = CONFIG.plank.offset;
  hull.AttachEntityToBoat(plank.instance, plankX, plankZ, true);
  hull.SetPlank(plank.instance);
  inst.sprite.attachFx(CONFIG.plank.prefab, {
    sprite: plank.instance.sprite,
    display: plank.display,
    active: SHOWN,
    background: true,
    // SetFinalOffset(2): drawn after the boat at the same foot.
    sortLayer: 2,
  });
  inst.onRemove(() => inst.sprite.detachFx(CONFIG.plank.prefab));
  // The five burnable_locator_medium children carry the boat's fires; burning boats are not ported.

  addComponent(inst, 'boatring', BoatRing<PrefabInstance>);
  addComponent(inst, 'hullhealth', HullHealth);
  addComponent(inst, 'boatphysics', BoatPhysics, (platform, ...shake) =>
    ShakeAllCamerasOnPlatform(world, platform, ...shake),
  );
  addComponent(inst, 'boatdrifter', BoatDrifter);
  addComponent(inst, 'savedrotation', SavedRotation);
  const health = addComponent(inst, 'health', Health, CONFIG.maxHealth);
  health.SetMaxHealth(CONFIG.maxHealth);
  health.nofadeout = CONFIG.nofadeout;
  // repairable (repairmaterial = MATERIALS.WOOD) comes before health in the source; Repairable binds the health it
  // repairs when constructed, so it is added once health exists.
  addComponent(inst, 'repairable', Repairable, undefined, CONFIG.repairMaterial);

  inst.SetStateGraph(inst => BoatStateGraph(inst));
  inst.sinkloot = empty_loot_function;
  inst.OnLoadPostPass = OnLoadPostPass;

  // wood_fn. spawnnewboatleak comes from hullhealth's leaks, which are not ported.
  inst.boat_crackle = CONFIG.crackle;
  inst.sinkloot = () => {
    const locus_point = inst.getPosition();
    const { count, inner, span } = CONFIG.sink;
    const loot_angle = (2 * Math.PI) / count;
    for (let i = 1; i <= count; i++) {
      const r = Math.sqrt(Math.random()) * span + inner;
      const t = (i + 2 * Math.random()) * loot_angle;
      SpawnFragment(world, locus_point, Math.cos(t) * r, Math.sin(t) * r);
    }
  };
  inst.postsinkfn = () => {
    // fx_boat_pop is not ported.
    inst.SoundEmitter.PlaySoundWithParams(inst.sounds.damage, { intensity: 1 });
    inst.SoundEmitter.PlaySoundWithParams(inst.sounds.sink);
  };
  return inst;
}

/** The Prefab("boat", wood_fn) boat.lua returns, with its PREFAB_SKINS. */
export function boatPrefabs(world: BoatWorld): Readonly<Record<typeof BOAT_ID, PrefabEntityDefinition<BoatInstance>>> {
  return {
    [BOAT_ID]: {
      fn: (_position, sprites) => wood_fn(world, sprites),
      assets: { animationArchive: CONFIG.archive, bank: CONFIG.bank, buildArchives: [CONFIG.archive] },
      skins: CONFIG.skins,
      physics: {
        make: makeBoatPhysics,
        radius: CONFIG.physics.radius,
        height: CONFIG.physics.height,
        followBody: true,
      },
      minimapIcon: CONFIG.minimap.icon,
    },
  };
}

export const boatRegistration = {
  create: boatPrefabs,
  families: { boats: definePrefabIds([BOAT_ID], true) },
};

export const BOAT_ITEM_ID = 'boat_item';
/** DEPLOYSPACING_RADIUS[DEPLOYSPACING.LARGE], in DST units. */
const DEPLOYSPACING_LARGE = 4;
/** TUNING.LARGE_FUEL: seg_time * 6. */
const LARGE_FUEL = 30 * 6;
/** CLIENT_CanDeployBoat's data for CanDeployBoatAtPointInWater, in DST units. */
const BOAT_DEPLOY_DATA = { boat_radius: CONFIG.radius, boat_extra_spacing: 0.2, min_distance_from_land: 0.2 } as const;

/**
 * boat_item_init_fn's inst.linked_skinname: the kit skin's build name, which matches the boat skin it deploys ("hack
 * that relies on the build name to match the linked skinname").
 */
function linked_skinname(inst: ItemEntity): string | undefined {
  if (inst.skinId === undefined) {
    return undefined;
  }
  const archive = (GROUND_ITEM_DEFINITIONS[BOAT_ITEM_ID]!.skinArchives as Readonly<Record<string, string>>)[
    inst.skinId
  ];
  if (archive === undefined) {
    throw new Error(`Unsupported ${BOAT_ITEM_ID} skin: ${inst.skinId}`);
  }
  return archive.replace(/^dynamic\//, '').replace(/\.zip$/, '');
}

/**
 * boat.lua ondeploy: the kit spawns the boat (in its linked skin) at the point, reskins a skinned boat's plank to
 * match, plays the boat's place state and hull:OnDeployed, and the kit is removed.
 */
function ondeploy(inst: ItemEntity, pt: THREE.Vector3, map: DeployMap): boolean {
  const boat = map.SpawnPrefab(CONFIG.prefab, pt, linked_skinname(inst));
  if (!(boat instanceof BoatInstance)) {
    return false;
  }
  const boat_hull = boat.components.hull;
  const skinname = boat.skinId;
  if (skinname !== undefined && boat_hull.plank instanceof WalkingPlankInstance) {
    // walkingplank_grass's branch belongs to the grass boat.
    if (boat_hull.plank.prefab === CONFIG.plank.prefab) {
      const plank_skinname = boat_hull.plank.prefab + skinname.slice(4);
      // TheSim:ReskinEntity(boat_hull.plank.GUID, nil, plank_skinname, boat.skin_id).
      boat_hull.plank.skinId = plank_skinname;
    }
  }
  // Physics:SetCollides(false), Teleport(pt.x, 0, pt.z), SetCollides(true): SpawnPrefab placed it at the point.
  boat.sg.goToState('place');
  boat.components.hull.OnDeployed();
  inst.remove();
  return true;
}

/**
 * boat.lua item_fn's components beyond the item catalog's: common_item_fn_pre's tags and common_item_fn_pst's
 * deployable and fuel. The art, floater and inventoryitem are the catalog's; the burnable, propagator and hauntable are
 * the ground prefab's (boatItemPrefabs). Being a floater-held deployer is not ported, so its hop-range check is skipped.
 */
export function configureBoatItemEntity(inst: ItemEntity): void {
  if (inst.prefab !== BOAT_ITEM_ID || inst.components.deployable) {
    return;
  }
  for (const tag of ['boatbuilder', 'deploykititem', 'usedeployspacingasoffset', 'deployable']) {
    inst.addTag(tag);
  }
  // inst.deploy_product = "boat".
  addComponent(inst, 'deployable', Deployable, (pt, _deployer, map) => ondeploy(inst, pt, map), {
    mode: 'CUSTOM',
    spacing: DEPLOYSPACING_LARGE * WORLD_SCALE,
    usegridplacer: false,
    // inst._custom_candeploy_fn = CLIENT_CanDeployBoat.
    candeploy: (pt, map) => map.canDeployBoatAtPointInWater?.(pt, inst, BOAT_DEPLOY_DATA) ?? false,
    // MakePlacer("boat_item_placer", "boat_01", "boat_test", "idle_full", onground) with wood_placer_postinit's
    // _set_placer_layer, as the placer scenario records them.
    placer: {
      bank: CONFIG.bank,
      build: CONFIG.build,
      animationArchive: CONFIG.archive,
      animation: CONFIG.clips[CONFIG.placer.clip].name,
      ground: groundLayering(CONFIG.placer),
    },
  });
  const fuel = addComponent(inst, 'fuel', Fuel);
  fuel.fuelvalue = LARGE_FUEL;
  fuel.fueltype = 'BURNABLE';
}

/** The boat kit on the ground: MakeLargeBurnable, MakeLargePropagator and MakeHauntableLaunch. */
export function boatItemPrefabs(world: ItemPrefabWorld): Record<typeof BOAT_ITEM_ID, ItemPrefabDefinition> {
  return {
    [BOAT_ITEM_ID]: groundItemPrefab(BOAT_ITEM_ID, world, {
      configure: inst => {
        bindBurnableItem(inst, world);
        MakeHauntableLaunch(inst);
      },
    }),
  };
}
