import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { Vector3 } from 'three';
import { addComponent } from './components';
import { Inspectable } from '../../componets/src/inspectable';
import { Leader } from '../../componets/src/statueglommerSignatures';
import type { EntityTask } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import { CHESTER_EYEBONE_CONFIG as CONFIG } from './generated/chester_eyebone.schema';
import { GROUND_ART_DEFINITIONS } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { bindItemWorld, type ItemPrefabDefinition } from './groundItems';
import { ChesterInstance } from './chester';
import { MakeHauntableLaunch, MakeInventoryPhysics } from './standardcomponents';
import { WORLD_SCALE } from './tile';
import { GetTime } from '../../componets/src/gameTimeScheduler';

export const CHESTER_EYEBONE_ID = CONFIG.prefab;
/** The inventory atlas and the base entry of the eyebone art. */
const ART = GROUND_ART_DEFINITIONS[CHESTER_EYEBONE_ID];
if (ART.atlas === undefined) {
  throw new Error('chester_eyebone needs an inventory atlas');
}
const INVENTORY_ATLAS: string = ART.atlas;
/** EyeboneState values, in the order Morph*Eyebone selects them. */
type EyeboneState = keyof typeof CONFIG.eye;

/** What the eyebone needs from its world beyond the item services. */
export interface EyeboneWorld extends ItemPrefabWorld {
  /** TheSim:FindFirstEntityWithTag, over the entities this world manages. */
  findPrefab?: (prefab: string) => import('./prefabInstance').PrefabInstance | undefined;
}

/** chester_eyebone.lua's inst fields and callbacks. */
export class ChesterEyeboneInstance extends ItemEntity {
  declare readonly components: ItemEntity['components'] & {
    leader: Leader;
    inspectable: Inspectable;
  };
  /** inst.EyeboneState: the eyebone's art variant; NORMAL until a morph or a load changes it. */
  EyeboneState: EyeboneState = 'NORMAL';
  openEye: string = CONFIG.eye.NORMAL.open;
  closedEye: string = CONFIG.eye.NORMAL.closed;
  isOpenEye?: boolean;
  /** inst.respawntask / respawntime: the pending Chester respawn. */
  respawntask?: EntityTask;
  respawntime?: number;
  /** inst.fixtask: the 1 s FixChester task OnPutInInventory starts. */
  fixtask?: EntityTask;
  scrapbook_anim?: string;
  scrapbook_specialinfo?: string;
  eyeboneWorld!: EyeboneWorld;
  MorphNormalEyebone!: () => void;
  MorphSnowEyebone!: () => void;
  MorphShadowEyebone!: () => void;
  RefreshEye!: (inst: ChesterEyeboneInstance) => void;
  SetBuild!: (inst: ChesterEyeboneInstance) => void;
  StopRespawn!: (inst: ChesterEyeboneInstance) => void;
}

registerItemEntityClass(CHESTER_EYEBONE_ID, (...args) => new ChesterEyeboneInstance(...args));

/** The skin archive the eyebone draws a skin's symbols from, or undefined for the base art. */
function skinArchive(skin: string | undefined): string | undefined {
  return skin === undefined ? undefined : ART.skinArchives[skin];
}

/** chester_eyebone.lua SetEye: the inventory image follows the skin and the eye state. */
function SetEye(inst: ChesterEyeboneInstance, inv_img: string): void {
  const skin_name = inst.skinId;
  const image = skin_name === undefined ? inv_img : inv_img.replace('chester_eyebone', skin_name);
  inst.components.inventoryitem.ChangeImageName(`${image}.tex`, INVENTORY_ATLAS);
}

/** chester_eyebone.lua OpenEye: the open image and the looping idle clip, once. */
function OpenEye(inst: ChesterEyeboneInstance): void {
  if (!inst.isOpenEye) {
    inst.isOpenEye = true;
    SetEye(inst, inst.openEye);
    inst.sprite.start('idle_loop');
  }
}

/** chester_eyebone.lua CloseEye: the closed image and the looping dead clip, once. */
function CloseEye(inst: ChesterEyeboneInstance): void {
  if (inst.isOpenEye) {
    inst.isOpenEye = undefined;
    SetEye(inst, inst.closedEye);
    inst.sprite.start('dead');
  }
}

/** chester_eyebone.lua RefreshEye: the current state's image. */
function RefreshEye(inst: ChesterEyeboneInstance): void {
  SetEye(inst, inst.isOpenEye ? inst.openEye : inst.closedEye);
}

/** chester_eyebone.lua SetBuild: skin symbols, or the state's build when no skin is worn. */
function SetBuild(inst: ChesterEyeboneInstance): void {
  const skin = inst.skinId;
  const archive = skinArchive(skin);
  const symbols = ['eyeball', 'eyebone01', 'lids'] as const;
  if (archive !== undefined) {
    const state = inst.EyeboneState === 'SHADOW' ? '_shadow' : inst.EyeboneState === 'SNOW' ? '_snow' : '';
    for (const symbol of symbols) {
      inst.sprite.setSymbolOverride(symbol, archive, symbol + state);
    }
  } else {
    for (const symbol of symbols) {
      inst.sprite.setSymbolOverride(symbol);
    }
    const build =
      inst.EyeboneState === 'SHADOW'
        ? 'chester_eyebone_shadow_build'
        : inst.EyeboneState === 'SNOW'
          ? 'chester_eyebone_snow_build'
          : 'chester_eyebone_build';
    inst.AnimState.SetBuild(build);
  }
}

/** chester_eyebone.lua MorphShadowEyebone. */
function MorphShadowEyebone(inst: ChesterEyeboneInstance): void {
  inst.openEye = CONFIG.eye.SHADOW.open;
  inst.closedEye = CONFIG.eye.SHADOW.closed;
  RefreshEye(inst);
  inst.EyeboneState = 'SHADOW';
  SetBuild(inst);
}

/** chester_eyebone.lua MorphSnowEyebone. */
function MorphSnowEyebone(inst: ChesterEyeboneInstance): void {
  inst.openEye = CONFIG.eye.SNOW.open;
  inst.closedEye = CONFIG.eye.SNOW.closed;
  RefreshEye(inst);
  inst.EyeboneState = 'SNOW';
  SetBuild(inst);
}

/** chester_eyebone.lua MorphNormalEyebone: the source resets the build before the state changes. */
function MorphNormalEyebone(inst: ChesterEyeboneInstance): void {
  inst.AnimState.SetBuild('chester_eyebone_build');
  inst.openEye = CONFIG.eye.NORMAL.open;
  inst.closedEye = CONFIG.eye.NORMAL.closed;
  RefreshEye(inst);
  inst.EyeboneState = 'NORMAL';
}

/** util.lua FindWalkableOffset, sampled around the ring with the injected map. */
function FindWalkableOffset(
  inst: ChesterEyeboneInstance,
  pt: Readonly<{ x: number; z: number }>,
  theta: number,
  radius: number,
  attempts: number,
  requireWalkable: boolean,
): Vector3 | undefined {
  const map = inst.eyeboneWorld.actionMap;
  for (let i = 0; i < attempts; i++) {
    const angle = theta + (i / attempts) * 2 * Math.PI;
    const offset = new Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius).multiplyScalar(WORLD_SCALE);
    const candidate = new Vector3(pt.x + offset.x, 0, pt.z + offset.z);
    if (!requireWalkable || !map || map.isPassableAtPoint(candidate)) {
      return offset;
    }
  }
  return undefined;
}

/** chester_eyebone.lua GetSpawnPoint: a walkable 30-unit ring offset. */
function GetSpawnPoint(inst: ChesterEyeboneInstance): Vector3 | undefined {
  const theta = Math.random() * 2 * Math.PI;
  const offset = FindWalkableOffset(
    inst,
    inst.position,
    theta,
    CONFIG.spawn.distance,
    CONFIG.spawn.attempts,
    CONFIG.spawn.requireWalkable,
  );
  return offset === undefined ? undefined : inst.position.clone().add(offset);
}

/** chester_eyebone.lua SpawnChester: spawn Chester at the walkable offset, facing the bone. */
function SpawnChester(inst: ChesterEyeboneInstance): ChesterInstance | undefined {
  const pt = inst.position;
  const spawn_pt = GetSpawnPoint(inst);
  if (spawn_pt === undefined) {
    return undefined;
  }
  const chester = inst.eyeboneWorld.spawnPrefab?.('chester', spawn_pt);
  if (!(chester instanceof ChesterInstance)) {
    return undefined;
  }
  chester.transform.setPosition(spawn_pt.x, 0, spawn_pt.z);
  chester.FacePoint(new Vector3(pt.x, 0, pt.z));
  const skins: Readonly<Record<string, { readonly linked?: string }>> = CONFIG.skins;
  const linked = inst.skinId === undefined ? undefined : skins[inst.skinId]?.linked;
  if (linked !== undefined) {
    chester.skinId = linked;
  }
  return chester;
}

/** chester_eyebone.lua StopRespawn: cancel the pending respawn task. */
function StopRespawn(inst: ChesterEyeboneInstance): void {
  if (inst.respawntask !== undefined) {
    inst.respawntask.Cancel();
    inst.respawntask = undefined;
    inst.respawntime = undefined;
  }
}

/** chester_eyebone.lua RebindChester: open the eye and lead the found or given Chester. */
function RebindChester(inst: ChesterEyeboneInstance, chester?: ChesterInstance): boolean {
  const found = chester ?? inst.eyeboneWorld.findPrefab?.('chester');
  if (found instanceof ChesterInstance) {
    OpenEye(inst);
    inst.ListenForEvent('death', () => StartRespawn(inst, CONFIG.respawnTime), found);
    const follower = found.components.follower;
    if (follower.leader !== inst) {
      follower.SetLeader(inst);
    }
    return true;
  }
  return false;
}

/** chester_eyebone.lua RespawnChester. */
function RespawnChester(inst: ChesterEyeboneInstance): void {
  StopRespawn(inst);
  const found = inst.eyeboneWorld.findPrefab?.('chester');
  RebindChester(inst, found instanceof ChesterInstance ? found : SpawnChester(inst));
}

/** chester_eyebone.lua StartRespawn: schedule the next Rebind/Spawn and close the eye. */
function StartRespawn(inst: ChesterEyeboneInstance, time = 0): void {
  StopRespawn(inst);
  inst.respawntask = inst.DoTaskInTime(time, () => RespawnChester(inst));
  inst.respawntime = GetTime() + time;
  CloseEye(inst);
}

/** chester_eyebone.lua FixChester: rebind an existing Chester, or wait while the bone is held. */
function FixChester(inst: ChesterEyeboneInstance): void {
  inst.fixtask = undefined;
  if (!RebindChester(inst)) {
    CloseEye(inst);
    if (inst.components.inventoryitem.owner !== null) {
      const remaining = inst.respawntime === undefined ? 0 : Math.max(0, inst.respawntime - GetTime());
      StartRespawn(inst, remaining);
    }
  }
}

/** chester_eyebone.lua OnPutInInventory: fix the binding a second after the bone is put away. */
function OnPutInInventory(inst: ChesterEyeboneInstance): void {
  if (inst.fixtask === undefined) {
    inst.fixtask = inst.DoTaskInTime(1, () => FixChester(inst));
  }
}

/** chester_eyebone.lua OnSave: the state and the remaining respawn. */
function OnSave(inst: ChesterEyeboneInstance, data: EntityPersistData): void {
  data.EyeboneState = inst.EyeboneState;
  if (inst.respawntime !== undefined) {
    const time = GetTime();
    if (inst.respawntime > time) {
      data.respawntimeremaining = inst.respawntime - time;
    }
  }
}

/** chester_eyebone.lua OnLoad: the morph and either the respawn or the open eye. */
function OnLoad(inst: ChesterEyeboneInstance, data: EntityPersistData): void {
  if (data === undefined) {
    return;
  }
  if (data.EyeboneState === 'SHADOW') {
    MorphShadowEyebone(inst);
  } else if (data.EyeboneState === 'SNOW') {
    MorphSnowEyebone(inst);
  }
  if (data.respawntimeremaining !== undefined) {
    inst.respawntime = data.respawntimeremaining + GetTime();
  } else {
    OpenEye(inst);
  }
}

/** chester_eyebone.lua GetStatus: the inspectable status while a respawn waits. */
function GetStatus(inst: ChesterEyeboneInstance): string | undefined {
  return inst.respawntask !== undefined ? 'WAITING' : undefined;
}

/** chester_eyebone.lua fn. */
function fn(world: EyeboneWorld): ChesterEyeboneInstance {
  const inst = world.newItem(CHESTER_EYEBONE_ID, (...args) => new ChesterEyeboneInstance(...args));
  inst.eyeboneWorld = world;
  inst.sprite.resetPresentation({ name: CONFIG.initialClip, billboard: true });
  inst.scrapbook_anim = CONFIG.scrapbookAnim;
  inst.scrapbook_specialinfo = CONFIG.scrapbookSpecialInfo;
  inst.minimap.SetPriority(CONFIG.minimapPriority);
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  bindItemWorld(inst, world);

  inst.EyeboneState = 'NORMAL';
  inst.openEye = CONFIG.eye.NORMAL.open;
  inst.closedEye = CONFIG.eye.NORMAL.closed;
  inst.isOpenEye = undefined;

  inst.components.inventoryitem.SetOnPutInInventoryFn(() => OnPutInInventory(inst));
  inst.components.inventoryitem.ChangeImageName(`${CONFIG.inventoryitem.initialImage}.tex`, INVENTORY_ATLAS);

  const inspectable = addComponent(inst, 'inspectable', Inspectable);
  inspectable.getstatus = () => GetStatus(inst);
  // Not ported: inspectable:RecordViews(), which fills the scrapbook's recorded views.

  addComponent(inst, 'leader', Leader);
  MakeHauntableLaunch(inst);

  // Chester's follower calls these with no argument, while the Lua functions take inst; the closures pass it.
  inst.MorphNormalEyebone = () => MorphNormalEyebone(inst);
  inst.MorphSnowEyebone = () => MorphSnowEyebone(inst);
  inst.MorphShadowEyebone = () => MorphShadowEyebone(inst);
  inst.StopRespawn = StopRespawn;
  inst.OnLoad = OnLoad;
  inst.OnSave = OnSave;
  inst.fixtask = inst.DoTaskInTime(1, () => FixChester(inst));
  inst.RefreshEye = RefreshEye;
  inst.SetBuild = SetBuild;
  return inst;
}

/** chester_eyebone.lua's Prefab. */
export function chesterEyebonePrefabs(world: EyeboneWorld): Record<string, ItemPrefabDefinition> {
  return {
    [CHESTER_EYEBONE_ID]: {
      fn: () => fn(world),
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: CONFIG.buildArchives,
        bank: CONFIG.bank,
      },
      skins: ART.skinArchives,
      // Lua 226: MakeInventoryPhysics(inst)
      physics: {
        make: (inst, radius) => MakeInventoryPhysics(inst, undefined, radius),
        radius: CONFIG.physics.radius,
      },
      minimapIcon: CONFIG.minimapIcon,
      onSpawned(inst) {
        world.configureItem(inst);
      },
    },
  };
}
