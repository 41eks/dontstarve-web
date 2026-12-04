import { LootDropper } from '../../componets/src/lootdropper';
import { addComponent, removeComponent } from './components';
import { Workable } from '../../componets/src/workable';
import { spawnStructureLoot, STRUCTURE_LOOT_RECIPES } from './structureLoot';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { SpriteState } from '@dontstarve-web/display';
import definitions from './definitions.json' with { type: 'json' };
import catalog from './groundItems.json' with { type: 'json' };
import { AnimState, type AnimStateArt } from '@dontstarve-web/animation/animState';
import type { WorldPhase } from '@dontstarve-web/signals';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Inventory } from '../../componets/src/inventory';
import { Occupiable } from '../../componets/src/occupiable';
import { Shelf } from '../../componets/src/shelf';
import { DefaultSleepTest, DefaultWakeTest, Sleeper } from '../../componets/src/sleeper';
import { Trader, type TradeAcceptance, type TradeItem } from '../../componets/src/trader';
import {
  LunarHailBuildup,
  LUNARHAIL_BUILDUP_DECAY_RATE,
  LUNARHAIL_BUILDUP_DECAY_TICK_TIME,
} from '../../componets/src/lunarhailbuildup';
import { SanityAura } from '../../componets/src/sanityaura';
import { Inspectable } from '../../componets/src/inspectable';
import { foods } from '../../componets/src/preparedfoods';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { buildingPlacer, buildingPrefab, SaveBuilding, type BuildingDeclaration } from './building';
import { restoreWorldItem, type PrefabWorldContext } from './worldContext';
import {
  BIRDCAGE_CONFIG as CONFIG,
  type GetBirdSanityAura as GetBirdSanityAuraFn,
  type GetHunger as GetHungerFn,
  type GoToSleep as GoToSleepFn,
  type OnBirdStarve as OnBirdStarveFn,
  type OnBuilt as OnBuiltFn,
  type OnEmptied as OnEmptiedFn,
  type OnLoad as OnLoadFn,
  type OnOccupied as OnOccupiedFn,
  type OnSave as OnSaveFn,
  type OnWorked as OnWorkedFn,
  type OnWorkFinished as OnWorkFinishedFn,
  type WakeUp as WakeUpFn,
} from './generated/birdcage.schema';
import {
  declareLunarHailBuildup,
  LUNARHAIL_SNOW_SYMBOLS,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
} from './standardcomponents';
import { BIRD_SOUNDS, isBirdId } from './birds';
import { PlaySound, type SoundEventPath } from './sound';

export const BIRDCAGE_ID = 'birdcage' as const;
export type BirdcageId = typeof BIRDCAGE_ID;
/** The schema's archive, initial clip and skins, as the placer and the skin catalog read them. */
const declaration: BuildingDeclaration = definitions.animatedBuildings.birdcage;
export const BIRDCAGE_SKIN_ARCHIVES: Readonly<Record<string, string>> = declaration.skinArchives!;

/** birdcage.lua MakePlacer("birdcage_placer", "birdcage", "bird_cage", "idle_empty"). */
export const BIRDCAGE_PLACER = buildingPlacer(declaration, 'birdcage');

/** birdcage.lua OnBirdStarve: the loot a starved bird leaves on the shelf, which rots there into a skeleton's. */
export const BIRDCAGE_STARVE_LOOT = 'smallmeat';

/** birdcage.lua CAGE_STATES: the suffix of the idle and hit clips, and the saved CAGE_STATE. */
export const CAGE_STATES = {
  DEAD: '_death',
  SKELETON: '_skeleton',
  EMPTY: '_empty',
  FULL: '_bird',
  SICK: '_sick',
} as const;
export type CageState = (typeof CAGE_STATES)[keyof typeof CAGE_STATES];
export type BirdcageStatus = 'GENERIC' | 'SLEEPING' | 'STARVING' | 'HUNGRY' | 'OCCUPIED' | 'DEAD' | 'SKELETON';
/** occupiable.lua OnSave: the occupant's GetSaveRecord. */
export type OccupiableSave = import('../../componets/src/occupiable').OccupiableSave<
  import('./saveRecord').HeldEntityRecord
>;

// birdcage.lua BUILD_OVERRIDES: poisoned canaries and mutated birds are not ported.
const BUILD_OVERRIDES: Readonly<Record<string, string>> = { canary_poisoned: 'canary', mutatedbird: 'bird_lunar' };
// birdcage.lua invalid_foods.
const INVALID_FOODS: ReadonlySet<string> = new Set(['bird_egg', 'bird_egg_cooked', 'rottenegg', 'woby_treat']);
const CLIPS = CONFIG.clips;
/** The sound DoSickAnimationTask plays on frame 11. */
const COUGH = 'dontstarve/creatures/together/canary/cough';

const ITEM_SOURCES: Readonly<Record<string, { readonly source: string }>> = catalog.items;

/** edible.foodtype == FOODTYPE.MEAT: prefabs/meats.lua items and cooked recipes with a MEAT primary type. */
export function isMeatFood(prefab: string): boolean {
  return (
    ITEM_SOURCES[prefab]?.source.endsWith('/meats.lua') === true ||
    (Object.hasOwn(foods, prefab) && (foods as Record<string, { foodtype?: string }>)[prefab].foodtype === 'MEAT')
  );
}

const isSeedItem = (prefab: string) => prefab === 'seeds' || prefab.includes('_seeds');
const seedOf = (prefab: string) => `${prefab.toLowerCase()}_seeds`;

/** birdcage.lua ShouldAcceptItem for an unpossessed (non-mutant) bird. */
export function birdcageAcceptsItem(prefab: string): boolean {
  return (
    !INVALID_FOODS.has(prefab) &&
    (Object.hasOwn(ITEM_SOURCES, seedOf(prefab)) || isSeedItem(prefab) || isMeatFood(prefab))
  );
}

/** birdcage.lua DigestFood: the product spawned by a fed item. */
export function digestedFoodProduct(prefab: string, random: () => number = Math.random): string | undefined {
  if (isMeatFood(prefab)) {
    return 'bird_egg';
  }
  if (Object.hasOwn(ITEM_SOURCES, seedOf(prefab))) {
    return seedOf(prefab);
  }
  // TryLuckRoll without luck: roll <= chance. The shrunken guano scale is not ported.
  return random() <= CONFIG.poopChance ? 'guano' : undefined;
}

interface BirdcageComponents {
  inspectable: Inspectable;
  lootdropper: LootDropper;
  inventory: Inventory;
  occupiable?: Occupiable<ItemEntity, BirdcageInstance>;
  workable: Workable<BirdcageInstance>;
  trader: Trader<TradeItem, unknown, BirdcageInstance>;
  sanityaura: SanityAura;
  lunarhailbuildup: LunarHailBuildup;
  shelf: Shelf<ItemEntity, BirdcageInstance>;
  sleeper?: Sleeper;
}

/** birdcage.lua's fields on the inst; fn is the constructor. */
export class BirdcageInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & BirdcageComponents;
  /** inst.CAGE_STATE */
  CAGE_STATE: CageState = CAGE_STATES.EMPTY;
  /** inst.bird_type: OnEmptied keeps it, as OnBirdStarve reads it afterwards. */
  bird_type?: string;
  /** inst.chirpsound */
  chirpsound?: SoundEventPath;
  /** inst.AnimationTask */
  AnimationTask?: EntityTask;
  /** RemoveEventCallback for item.OnRotFn. */
  stopRot?: () => void;
  /** The bird's appearance slot; the cage's own skin declaration stays independent. */
  readonly birdAnimState = new AnimState();
  /** The owner address the inventory component builds for its slot. */
  get id(): string {
    return String(this.entityId);
  }

  constructor(world: PrefabWorldContext, art?: AnimStateArt) {
    super(BIRDCAGE_ID, new SpriteState({ name: CLIPS[CONFIG.initialClip].name, held: true, billboard: true }));
    const { scheduler } = world;
    if (!scheduler) {
      throw new Error("A birdcage needs the world's scheduler");
    }
    this.BindWorld(world);
    this.sprite.declareAnimState('bird', this.birdAnimState.json, art);
    for (const tag of CONFIG.tags) {
      this.addTag(tag);
    }
    MakeSnowCoveredPristine(this);

    addComponent(this, 'inspectable', Inspectable).getstatus = () => GetStatus(this);
    addComponent(this, 'lootdropper', LootDropper, spawnStructureLoot(this), STRUCTURE_LOOT_RECIPES);
    AddOccupiable(this);

    const workable = addComponent(this, 'workable', Workable<BirdcageInstance>);
    workable.SetWorkAction(CONFIG.workable.action);
    workable.SetWorkLeft(CONFIG.workable.workLeft);
    workable.SetOnFinishCallback(OnWorkFinished);
    workable.SetOnWorkCallback(OnWorked);

    const trader = addComponent(this, 'trader', Trader<TradeItem, unknown, BirdcageInstance>);
    trader.SetAbleToAcceptTest(AbleToAcceptTest);
    trader.SetAcceptTest(ShouldAcceptItem);
    trader.SetOnAccept(OnGetItem);
    trader.SetOnRefuse(OnRefuseItem);
    trader.Disable();

    addComponent(this, 'sanityaura', SanityAura).aurafn = (_inst, observer) => GetBirdSanityAura(this, observer);

    const inventory = addComponent(
      this,
      'inventory',
      Inventory,
      CONFIG.inventorySlots,
      (item, position) => world.dropItem?.(item, position),
      undefined,
      world.spawnItem,
    );

    const shelf = addComponent(this, 'shelf', Shelf<ItemEntity, BirdcageInstance>, inventory);
    shelf.SetOnShelfItem(OnGetShelfItem);
    shelf.SetOnTakeItem(OnLoseShelfItem);

    MakeSnowCovered(this);
    // MakeSnowCovered's MakeLunarHailBuildup; its UpdateLunarHailBuildup is the display's, from the declared symbols.
    const hail = addComponent(
      this,
      'lunarhailbuildup',
      LunarHailBuildup,
      scheduler,
      LUNARHAIL_BUILDUP_DECAY_TICK_TIME,
      LUNARHAIL_BUILDUP_DECAY_RATE,
    );
    declareLunarHailBuildup(this, LUNARHAIL_SNOW_SYMBOLS, hail);
    // SetLunarHailBuildupAmountLarge.
    hail.SetTotalWorkAmount(CONFIG.lunarHail.totalWork);
    hail.SetMoonGlassAmount(CONFIG.lunarHail.moonGlass);

    this.ListenForEvent('onbuilt', OnBuilt);
    this.ListenForEvent('gotosleep', GoToSleep);
    this.ListenForEvent('onwakeup', WakeUp);

    this.OnSave = OnSave;
    this.OnLoad = OnLoad;
    this.OnLoadPostPass = OnLoadPostPass;
    this.onRemove(() => OnRemoveEntity(this));
  }
}

const GetBird = (inst: BirdcageInstance): ItemEntity | undefined => inst.components.occupiable?.GetOccupant();

/** GetBirdSanityAura: the aura of the bird itself. */
const GetBirdSanityAura: GetBirdSanityAuraFn = (inst, observer) =>
  GetBird(inst)?.components.sanityaura?.GetBaseAura(observer) ?? 0;

/** GetHunger: the bird's remaining freshness. */
const GetHunger: GetHungerFn = bird => bird?.components.perishable.percent.value ?? 1;

/** SetBirdType: swap the override build for the bird's own build. */
function SetBirdType(inst: BirdcageInstance, bird: string | undefined): void {
  if (inst.bird_type !== undefined) {
    inst.birdAnimState.ClearOverrideBuild(`${inst.bird_type}_build`);
  }
  inst.bird_type = bird === undefined ? undefined : (BUILD_OVERRIDES[bird] ?? bird);
  if (inst.bird_type !== undefined && isBirdId(inst.bird_type)) {
    inst.birdAnimState.AddOverrideBuild(`${inst.bird_type}_build`);
  }
}

function SetCageState(inst: BirdcageInstance, state: CageState): void {
  inst.CAGE_STATE = state;
}

function PlayStateAnim(inst: BirdcageInstance, anim: string, loop = false): void {
  inst.AnimState.PlayAnimation(anim + inst.CAGE_STATE, loop);
}

function PushStateAnim(inst: BirdcageInstance, anim: string, loop = false): void {
  inst.AnimState.PushAnimation(anim + inst.CAGE_STATE, loop);
}

function DoPlaySound(inst: BirdcageInstance, soundname: SoundEventPath | undefined): void {
  if (soundname) {
    PlaySound(soundname, inst.position);
  }
}

/** The world's perish clock reaches a bird or item the cage now holds. */
function BindPerishWorld(inst: BirdcageInstance, item: ItemEntity): void {
  const { perishClock, scheduler } = inst.worldServices ?? {};
  if (perishClock && scheduler) {
    item.components.perishable.BindWorld({ perishClock, scheduler });
  }
}

function DigestFood(inst: BirdcageInstance, prefab: string): void {
  const product = digestedFoodProduct(prefab);
  if (product) {
    inst.worldServices?.dropLoot?.([{ itemId: product, count: 1 }], inst.position.clone());
  }
  // Refill bird stomach.
  const bird = GetBird(inst);
  if (bird && !bird.isRemoved) {
    bird.components.perishable.SetPercent(1);
  }
}

/** trader.lua AbleToAccept's sleeper check. */
function AbleToAcceptTest(inst: BirdcageInstance): TradeAcceptance {
  return inst.components.sleeper?.IsAsleep() ? { ok: false, reason: 'SLEEPING' } : { ok: true };
}

function ShouldAcceptItem(_inst: BirdcageInstance, item: TradeItem): boolean {
  return birdcageAcceptsItem(item.prefab);
}

function OnGetItem(inst: BirdcageInstance, _giver: unknown, item: TradeItem): void {
  // If you're sleeping, wake up.
  if (inst.components.sleeper?.IsAsleep()) {
    inst.components.sleeper.WakeUp();
  }
  const prefab = item.prefab;
  if (isMeatFood(prefab) || isSeedItem(prefab) || Object.hasOwn(ITEM_SOURCES, seedOf(prefab))) {
    // Peck, peck, peck, hop, idle; the food is digested 60 frames later.
    inst.sprite.playOnce(CLIPS.peck.name);
    inst.sprite.pushAnimation(CLIPS.peck.name);
    inst.sprite.pushAnimation(CLIPS.peck.name);
    inst.sprite.pushAnimation(CLIPS.hop.name);
    PushStateAnim(inst, 'idle', true);
    inst.DoTaskInTime(CONFIG.digestDelay, () => DigestFood(inst, prefab));
  }
}

function OnRefuseItem(inst: BirdcageInstance): void {
  inst.sprite.playOnce(CLIPS.flap.name);
  PushStateAnim(inst, 'idle', true);
  DoPlaySound(inst, 'dontstarve/birds/wingflap_cage');
}

/** DoAnimationTask: the hunger of the bird picks the idle variant and its sounds. */
function DoAnimationTask(inst: BirdcageInstance): void {
  const hunger = GetHunger(GetBird(inst));
  const rand = Math.random();
  const chirp = inst.chirpsound;
  const soundAt = (frame: number, sound: SoundEventPath | undefined) =>
    inst.DoTaskInTime(frame * FRAMES, () => DoPlaySound(inst, sound));
  if (hunger < 0.33) {
    if (rand < 0.75) {
      inst.sprite.playOnce(CLIPS.idle_bird3.name);
      for (const frame of [5, 15, 28, 99]) {
        soundAt(frame, 'dontstarve/birds/wingflap_cage');
      }
      for (const frame of [4, 27, 42, 100]) {
        soundAt(frame, chirp);
      }
    }
  } else if (hunger < 0.66) {
    if (rand < 0.5) {
      inst.sprite.playOnce(CLIPS.idle_bird2.name);
      for (const frame of [26, 81, 96]) {
        soundAt(frame, chirp);
      }
    }
  } else if (rand < 0.5) {
    inst.sprite.playOnce(CLIPS.caw.name);
    DoPlaySound(inst, chirp);
  } else if (rand < 0.6) {
    inst.sprite.playOnce(CLIPS.flap.name);
    DoPlaySound(inst, 'dontstarve/birds/wingflap_cage');
  } else {
    inst.sprite.playOnce(CLIPS.hop.name);
  }
  PushStateAnim(inst, 'idle', true);
}

function StartAnimationTask(inst: BirdcageInstance): void {
  inst.AnimationTask?.Cancel();
  inst.AnimationTask = inst.DoPeriodicTask(CONFIG.animationPeriod, DoAnimationTask);
}

function StopAnimationTask(inst: BirdcageInstance): void {
  inst.AnimationTask?.Cancel();
  inst.AnimationTask = undefined;
}

function ShouldSleep(inst: BirdcageInstance, cycle: WorldPhase): boolean {
  const bird = GetBird(inst);
  return bird !== undefined && DefaultSleepTest(inst, cycle) && GetHunger(bird) >= 0.33;
}

function ShouldWake(inst: BirdcageInstance, cycle: WorldPhase): boolean {
  const bird = GetBird(inst);
  return (bird !== undefined && DefaultWakeTest(inst, cycle)) || GetHunger(bird) < 0.33;
}

const GoToSleep: GoToSleepFn = inst => {
  if (inst.components.occupiable?.IsOccupied()) {
    StopAnimationTask(inst);
    inst.sprite.playOnce(CLIPS.sleep_pre.name);
    inst.sprite.pushAnimation(CLIPS.sleep_loop.name, true);
  }
};

const WakeUp: WakeUpFn = inst => {
  if (inst.components.occupiable?.IsOccupied()) {
    inst.sprite.playOnce(CLIPS.sleep_pst.name);
    PushStateAnim(inst, 'idle', true);
    StartAnimationTask(inst);
  }
};

const OnOccupied: OnOccupiedFn = (inst, bird) => {
  BindPerishWorld(inst, bird);
  SetCageState(inst, CAGE_STATES.FULL);
  // Only if the bird can actually sleep: every ported bird has a sleeper in birds.lua.
  const getWatchWorldContent = inst.worldServices?.getWatchWorldContent;
  if (getWatchWorldContent) {
    const sleeper = addComponent(inst, 'sleeper', Sleeper, getWatchWorldContent);
    sleeper.sleeptestfn = ShouldSleep;
    sleeper.waketestfn = ShouldWake;
  }
  inst.components.trader.Enable();
  SetBirdType(inst, bird.prefab);
  inst.chirpsound = isBirdId(bird.prefab) ? BIRD_SOUNDS[bird.prefab].chirp : undefined;
  inst.sprite.playOnce(CLIPS.flap.name);
  DoPlaySound(inst, 'dontstarve/birds/wingflap_cage');
  PushStateAnim(inst, 'idle', true);
  StartAnimationTask(inst);
};

const OnEmptied: OnEmptiedFn = inst => {
  if (inst.bird_type !== undefined) {
    inst.birdAnimState.ClearOverrideBuild(`${inst.bird_type}_build`);
  }
  SetCageState(inst, CAGE_STATES.EMPTY);
  removeComponent(inst, 'sleeper');
  inst.components.trader.Disable();
  PlayStateAnim(inst, 'idle', false);
  StopAnimationTask(inst);
};

const OnWorkFinished: OnWorkFinishedFn = inst => {
  // If there is a bird inside drop the proper loot (bird, meat or rot).
  if (inst.components.occupiable?.IsOccupied()) {
    const item = inst.components.occupiable.Harvest();
    if (item) {
      inst.worldServices?.dropItem?.(item, inst.position.clone());
    }
  }
  inst.components.lootdropper.DropLoot();
  inst.components.inventory.DropEverything();
  inst.worldServices?.fx?.collapse?.('small', inst.position, CONFIG.collapseMaterial);
  inst.remove();
};

const OnWorked: OnWorkedFn = inst => {
  PlayStateAnim(inst, 'hit', false);
  if (inst.components.occupiable?.IsOccupied()) {
    inst.sprite.pushAnimation(CLIPS.flap.name);
    DoPlaySound(inst, 'dontstarve/birds/wingflap_cage');
  }
  PushStateAnim(inst, 'idle', true);
};

const OnBuilt: OnBuiltFn = inst => {
  inst.sprite.playOnce(CLIPS.place.name);
  PushStateAnim(inst, 'idle', false);
  DoPlaySound(inst, 'dontstarve/common/birdcage_craft');
};

function OnBirdRot(inst: BirdcageInstance): void {
  StopAnimationTask(inst);
  SetCageState(inst, CAGE_STATES.SKELETON);
  PlayStateAnim(inst, 'idle', false);
  // Mutated birds do not have a skeleton to show so always default back to one that does.
  SetBirdType(inst, 'crow');
  inst.DoTaskInTime(0, () => {
    const item = inst.components.inventory.GetItemInSlot(1);
    if (item) {
      inst.components.shelf.PutItemOnShelf(item);
    }
  });
}

const OnBirdStarve: OnBirdStarveFn = (inst, bird) => {
  StopAnimationTask(inst);
  SetCageState(inst, CAGE_STATES.DEAD);
  inst.sprite.playOnce(CLIPS.death.name);
  if (isBirdId(bird.prefab)) {
    DoPlaySound(inst, BIRD_SOUNDS[bird.prefab].death);
  }
  PushStateAnim(inst, 'idle', false);
  // Needed here because OnEmptied is called before this callback, which clears the build override.
  SetBirdType(inst, inst.bird_type);
  // Put loot on "shelf".
  const loot = inst.worldServices?.spawnItem?.({ itemId: BIRDCAGE_STARVE_LOOT, count: 1 });
  if (loot) {
    inst.components.inventory.GiveItem(loot);
    inst.components.shelf.PutItemOnShelf(loot);
  }
};

/** The occupiable fn registers, and OnLoseShelfItem registers again after OnGetShelfItem removed it. */
function AddOccupiable(inst: BirdcageInstance): void {
  const occupiable = addComponent(inst, 'occupiable', Occupiable<ItemEntity, BirdcageInstance>, record =>
    restoreWorldItem(inst, record),
  );
  occupiable.occupanttype = CONFIG.occupantType;
  occupiable.onoccupied = OnOccupied;
  occupiable.onemptied = inst => OnEmptied(inst, undefined);
  occupiable.onperishfn = OnBirdStarve;
}

function OnGetShelfItem(inst: BirdcageInstance, item: ItemEntity): void {
  BindPerishWorld(inst, item);
  // De-activate occupiable.
  removeComponent(inst, 'occupiable');
  inst.components.shelf.cantakeitem = true;
  inst.stopRot?.();
  inst.stopRot = item.ListenForEvent('perished', () => OnBirdRot(inst));
}

function OnLoseShelfItem(inst: BirdcageInstance): void {
  inst.stopRot?.();
  inst.stopRot = undefined;
  // Activate occupiable.
  if (!inst.components.occupiable) {
    AddOccupiable(inst);
  }
  const bird = GetBird(inst);
  if (bird) {
    OnOccupied(inst, bird);
  } else {
    OnEmptied(inst, bird);
  }
}

/** birdcage.lua OnSave: CAGE_STATE and bird_type; occupiable saves the bird and the inventory the shelf's item. */
const OnSave: OnSaveFn = (inst, data) => {
  SaveBuilding(inst, data);
  data.CAGE_STATE = inst.CAGE_STATE;
  if (inst.bird_type !== undefined) {
    data.bird_type = inst.bird_type;
  }
};

/** DoSickAnimationTask */
function DoSickAnimationTask(inst: BirdcageInstance): void {
  const clip = Math.random() < 0.5 ? CLIPS.idle_sick2 : CLIPS.idle_sick3;
  inst.sprite.playOnce(clip.name);
  inst.DoTaskInTime(11 * FRAMES, () => DoPlaySound(inst, COUGH));
  PushStateAnim(inst, 'idle', false);
  // GetCurrentAnimationLength, from the schema: a sleeping cage draws no clip.
  inst.AnimationTask = inst.DoTaskInTime(clip.frames * FRAMES + Math.random() * 2, DoSickAnimationTask);
}

/** StartSickAnimationTask */
function StartSickAnimationTask(inst: BirdcageInstance): void {
  inst.AnimationTask?.Cancel();
  inst.AnimationTask = inst.DoTaskInTime(Math.random() * 2, DoSickAnimationTask);
}

/**
 * birdcage.lua OnLoad, after the components' own (occupiable's bird, the inventory's item). OnBirdPoisoned is not
 * ported (no toadstoolspawner sends birdpoisoned), so only a save brings the SICK state.
 */
const OnLoad: OnLoadFn = (inst, data) => {
  if (data.CAGE_STATE !== undefined) {
    SetCageState(inst, data.CAGE_STATE);
  }
  if (data.bird_type !== undefined) {
    SetBirdType(inst, data.bird_type);
  }
  if (inst.CAGE_STATE === CAGE_STATES.SICK) {
    PlayStateAnim(inst, 'idle', false);
    StartSickAnimationTask(inst);
  } else {
    PlayStateAnim(inst, 'idle', true);
  }
};

/** OnLoadPostPass: check in inventory, put on shelf if needed. */
function OnLoadPostPass(inst: BirdcageInstance): void {
  const item = inst.components.inventory.GetItemInSlot(1);
  if (item) {
    inst.components.shelf.PutItemOnShelf(item);
  }
}

/** GetStatus */
function GetStatus(inst: BirdcageInstance): BirdcageStatus {
  if (inst.CAGE_STATE === CAGE_STATES.EMPTY) {
    return 'GENERIC';
  }
  if (inst.CAGE_STATE === CAGE_STATES.FULL) {
    const hunger = GetHunger(GetBird(inst));
    return inst.components.sleeper?.IsAsleep()
      ? 'SLEEPING'
      : hunger < 0.33
        ? 'STARVING'
        : hunger < 0.66
          ? 'HUNGRY'
          : 'OCCUPIED';
  }
  if (inst.CAGE_STATE === CAGE_STATES.DEAD || inst.CAGE_STATE === CAGE_STATES.SICK) {
    return 'DEAD';
  }
  return 'SKELETON';
}

function OnRemoveEntity(inst: BirdcageInstance): void {
  inst.stopRot?.();
  inst.sprite.declareAnimState('bird', undefined);
}

export function birdcagePrefabs(
  world: PrefabWorldContext,
): Readonly<Record<BirdcageId, PrefabEntityDefinition<BirdcageInstance>>> {
  const { fn, skins, physics, onSpawned } = buildingPrefab(
    declaration,
    CONFIG.bank,
    CONFIG.physicsRadius,
    (_position, sprites) => new BirdcageInstance(world, sprites.archives),
  );
  return {
    [BIRDCAGE_ID]: {
      fn,
      skins,
      physics,
      onSpawned,
      // MakeSnowCoveredPristine's OverrideSymbol("snow", "snow", "snow") is snow.zip.
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [CONFIG.archive, `${CONFIG.snow.build}.zip`],
        bank: CONFIG.bank,
      },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}
