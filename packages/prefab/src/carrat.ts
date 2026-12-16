import { ItemEntity } from '@dontstarve-web/inventory';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { CarratBrain } from '../../brains/src/carratbrain';
import type { BrainWorld } from '../../behaviours/src/types';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { Cookable } from '../../componets/src/cookable';
import { Eater } from '../../componets/src/eater';
import { Health } from '../../componets/src/health';
import { HomeSeeker } from '../../componets/src/homeseeker';
import { Inspectable } from '../../componets/src/inspectable';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { Sleeper } from '../../componets/src/sleeper';
import { Tradable } from '../../componets/src/tradable';
import { Workable } from '../../componets/src/workable';
import { luaFunction } from '../../componets/src/luaTrace';
import { CarratStateGraph, type CarratGraph } from '../../stategraphs/src/SGcarrat';
import { addComponent, removeComponent } from './components';
import { Pickable } from './components/pickable';
import { CARRAT_CONFIG as CONFIG } from './generated/carrat.schema';
import type * as Lua from './generated/carrat.schema';
import { groundLootSpawner, type ItemPrefabWorld } from './groundPrefab';
import { bindItemWorld, type ItemPrefabDefinition } from './groundItems';
import type { EntityTask, PrefabInstance } from './prefabInstance';
import { CreateBrainWorld } from './shadowcreature';
import {
  DefaultBurntFnInWorld,
  DefaultExtinguishFn,
  MakeCharacterPhysics,
  addBurnable,
  addPropagator,
  MakeFeedableSmallLivestock,
  MakeHauntablePanic,
  MakeTinyFreezableCharacter,
} from './standardcomponents';
import { spawnWorldItem } from './worldContext';

const { tuning, clips } = CONFIG;
const lengths = new Map(Object.entries(CONFIG.clipSeconds));
SetSharedLootTable(CONFIG.prefab, CONFIG.loot);

export class CarratInstance extends ItemEntity {
  declare readonly components: ItemEntity['components'] & {
    yotc_racecompetitor?: {
      next_checkpoint?: PrefabInstance;
      walkspeechdone?: boolean;
      IsStartingLate(): boolean;
      racestate: string;
      race_prize?: readonly unknown[];
      finished_first?: boolean;
      IsExhausted(): boolean;
    };
    entitytracker?: import('../../componets/src/entitytracker').EntityTracker<PrefabInstance>;
    yotc_racestats?: {
      GetBestStats(): number[];
      GetSpeedModifier(): number;
      GetDirectionModifier(): number;
      GetStaminaModifier(): number;
    };
    locomotor: LocoMotor;
    health: Health;
    combat: Combat;
    eater: Eater;
    lootdropper: LootDropper;
    homeseeker: HomeSeeker<PrefabInstance>;
    inspectable: Inspectable;
    cookable: Cookable<CarratInstance>;
    sleeper?: Sleeper;
    tradable?: Tradable;
    pickable?: Pickable;
    workable?: Workable<CarratInstance>;
    burnable: import('../../componets/src/burnable').Burnable;
    propagator: import('../../componets/src/propagator').Propagator;
    freezable: import('../../componets/src/freezable').Freezable;
    hauntable: import('../../componets/src/hauntable').Hauntable;
  };
  declare sg: CarratGraph;
  declare brain: CarratBrain | undefined;
  declare SoundEmitter: import('./soundEmitter').SoundEmitter;
  sounds = CONFIG.sounds;
  world!: BrainWorld;
  itemWorld!: ItemPrefabWorld;
  animstate!: AnimPlayback;
  _color?: string;
  _is_burrowed?: boolean;
  _planted_ruffle_task?: EntityTask;
  _trained_today?: boolean;
  beefalo_carrat?: true;
  shadowEnabled = false;
  _setcolorfn!: Lua.common_setcolor;
  GoToSubmerged!: Lua.go_to_submerged;
  GoToEmerged!: Lua.go_to_emerged;
  setbeefalocarratrat!: Lua.setbeefalocarratrat;
  settrapdata!: Lua.settrapdata;
  restoredatafromtrap!: Lua.getcarratfromtrap;
  // conventions-allow instance-method: BrainInst clock
  getTime() {
    return this.GetTime();
  }
  // conventions-allow instance-method: BrainInst random source
  random() {
    return Math.random();
  }
  // conventions-allow instance-method: EntityScript default loot level
  GetDeathLootLevel() {
    return 0;
  }
  // conventions-allow instance-method: EntityScript death loot for CommonStates
  DropDeathLoot() {
    this.components.lootdropper?.DropLoot(this.getPosition());
  }
  // conventions-allow instance-method: Transform six-faced mode except while burrowing
  override setRotation(degrees: number) {
    super.setRotation(degrees);
    if (!this._is_burrowed && this.sg?.stateName !== 'submerge') {
      this.sprite.setFacingRotation(degrees, CONFIG.facings);
    }
  }
}

// Lua 84-111. The separate worldgen prefab only overrides carrot_parts.
const common_setcolor: Lua.common_setcolor = (inst, color) => {
  if (color === 'RANDOM') {
    color = CONFIG.colours[Math.floor(inst.random() * (CONFIG.colours.length + 1))];
  }
  if (color === 'NEUTRAL') {
    color = undefined;
  }
  for (const symbol of CONFIG.symbols) {
    if (color === undefined) {
      inst.AnimState.ClearOverrideSymbol(symbol);
    } else {
      inst.AnimState.OverrideSymbol(symbol, CONFIG.swap, color + '_' + symbol);
    }
  }
  inst.components.inventoryitem.ChangeImageName(
    (color ? CONFIG.prefab + '_' + color : CONFIG.prefab) + '.tex',
    'images/inventoryimages1.xml',
  );
  inst._color = color;
};
// Lua 113-146
const common_onsave: Lua.common_onsave = (inst, data) => {
  if (inst._color !== undefined) {
    data.color = inst._color;
  }
  if (inst.beefalo_carrat) {
    data.beefalo_carrat = true;
  }
  if (inst._is_burrowed !== undefined) {
    data.is_burrowed = inst._is_burrowed;
  }
  if (inst._trained_today !== undefined) {
    data.has_trained = inst._trained_today;
  }
};
const common_onload: Lua.common_onload = (inst, data) => {
  if (data.color !== undefined) {
    common_setcolor(inst, data.color);
  }
  if (data.is_burrowed) {
    inst.sg.goToState('submerged');
  }
  // Not ported (Lua 132-145): IsSpecialEventActive(SPECIAL_EVENTS.YOTC), spread_stats and named.
};
// Lua 180-202
const on_submerged_ignite: Lua.on_submerged_ignite = inst => {
  inst.GoToEmerged(inst);
  inst.sg.goToState('emerge_fast');
};
const on_submerged_picked: Lua.on_submerged_picked = inst => {
  inst.GoToEmerged(inst);
  inst.sg.goToState('emerge_fast');
};
const on_submerged_dug_up: Lua.on_submerged_dug_up = (inst, digger) => {
  void digger;
  inst.GoToEmerged(inst);
  inst.sg.goToState('dug_up');
};
const on_submerged_haunt_fn: Lua.on_submerged_haunt_fn = () => true;
const play_special_submerged_idle: Lua.play_special_submerged_idle = inst => {
  inst.AnimState.PlayAnimation(clips.planted_ruffle.name, false);
  inst.AnimState.PushAnimation(clips.planted.name, false);
};
const go_to_submerged: Lua.go_to_submerged = luaFunction('go_to_submerged', (inst: CarratInstance) => {
  // Lua 206-234
  for (const tag of CONFIG.submergedRemove) {
    inst.removeTag(tag);
  }
  // Not ported (Lua 213-222): yotc_racecompetitor:CollectPrize().
  for (const name of ['locomotor', 'cookable', 'lootdropper', 'combat', 'sleeper', 'tradable', 'freezable'] as const) {
    removeComponent(inst, name);
  }
  const { inventoryitem, burnable, propagator, hauntable } = inst.components;
  inventoryitem.canbepickedup = false;
  // Lua 237-246
  burnable.canlight = true;
  burnable.SetOnIgniteFn(() => on_submerged_ignite(inst));
  burnable.SetOnExtinguishFn(() => DefaultExtinguishFn(inst));
  burnable.SetOnBurntFn(() => DefaultBurntFnInWorld(inst));
  propagator.acceptsheat = true;
  hauntable.SetCooldown(undefined);
  hauntable.SetOnHauntFn(() => on_submerged_haunt_fn(inst));
  hauntable.SetHauntValue(CONFIG.hauntValue);
  // Lua 249-257
  const pick = addComponent(inst, 'pickable', Pickable, undefined, undefined, 1, undefined, undefined, undefined, {
    scheduler: inst.itemWorld.scheduler,
  });
  pick.picksound = CONFIG.pickSound;
  pick.onpickedfn = () => on_submerged_picked(inst);
  const work = addComponent(inst, 'workable', Workable<CarratInstance>);
  work.SetWorkAction('DIG');
  work.SetOnFinishCallback(on_submerged_dug_up);
  work.SetWorkLeft(CONFIG.workLeft);
  // Not ported (Lua 260-261): SetPrefabNameOverride and SetRayTestOnBB.
  const period = tuning.PLANTED_RUFFLE_TIME;
  inst._planted_ruffle_task = inst.DoPeriodicTask(
    period,
    play_special_submerged_idle,
    1 + Math.floor(inst.random() * period),
  );
  inst.SetBrain(undefined);
  inst._is_burrowed = true;
});
// Lua 275-277
const on_cooked_fn: Lua.on_cooked_fn = (inst, cooker, chef) => {
  void [cooker, chef];
  inst.SoundEmitter.PlaySound(inst.sounds.hit);
};
// Lua 382-386. Not ported (Lua 388-442): YOTC race registration.
const on_dropped: Lua.on_dropped = inst => inst.sg.goToState('stunned');

function addLocomotor(inst: CarratInstance) {
  const loco = addComponent(inst, 'locomotor', LocoMotor, {
    arriveDistance: dstUnitsToWorld(0.15),
    pathfinder: inst.itemWorld.rabbitWorld?.pathfinder,
  });
  loco.walkspeed = dstUnitsToWorld(tuning.WALK_SPEED);
  loco.runspeed = dstUnitsToWorld(tuning.RUN_SPEED);
}
function addCookable(inst: CarratInstance) {
  const cook = addComponent(inst, 'cookable', Cookable<CarratInstance>, prefab =>
    spawnWorldItem(inst, { itemId: prefab, count: 1 }),
  );
  cook.product = CONFIG.cookProduct;
  cook.SetOnCookedFn(on_cooked_fn);
}
function addLoot(inst: CarratInstance) {
  const { spawnGroundItem } = inst.itemWorld;
  addComponent(
    inst,
    'lootdropper',
    LootDropper,
    spawnGroundItem ? groundLootSpawner({ spawnGroundItem }) : () => undefined,
  ).SetChanceLootTable(CONFIG.prefab);
}
function addSleeper(inst: CarratInstance) {
  const watch = inst.itemWorld.getWatchWorldContent;
  if (watch) {
    addComponent(inst, 'sleeper', Sleeper, watch, () => inst.random(), WORLD_SCALE);
  }
}
// Lua 445-506
const go_to_emerged: Lua.go_to_emerged = luaFunction('go_to_emerged', (inst: CarratInstance) => {
  for (const tag of CONFIG.emergedAdd) {
    inst.addTag(tag);
  }
  removeComponent(inst, 'pickable');
  removeComponent(inst, 'workable');
  const { burnable, propagator, perishable } = inst.components;
  burnable.canlight = false;
  burnable.SetOnIgniteFn(undefined);
  burnable.SetOnExtinguishFn(undefined);
  burnable.SetOnBurntFn(undefined);
  propagator.acceptsheat = false;
  MakeHauntablePanic(inst);
  perishable.SetPercent(1);
  addLocomotor(inst);
  addLoot(inst);
  addCookable(inst);
  addComponent(inst, 'combat', Combat).hiteffectsymbol = CONFIG.hitSymbol;
  addSleeper(inst);
  addComponent(inst, 'tradable', Tradable);
  MakeTinyFreezableCharacter(inst, CONFIG.freezeSymbol);
  if (inst._planted_ruffle_task) {
    inst._planted_ruffle_task.Cancel();
    inst._planted_ruffle_task = undefined;
  }
  inst.SetBrain(i => new CarratBrain(i));
  inst._is_burrowed = false;
});
// Lua 592-618. Not ported (Lua 595-598,606-617): YOTC stats.
const settrapdata: Lua.settrapdata = inst => ({ colour: inst._color });
const getcarratfromtrap: Lua.getcarratfromtrap = (inst, data) => {
  if (data.colour) {
    inst._setcolorfn(inst, data.colour);
  }
};
// Lua 658
const setbeefalocarratrat: Lua.setbeefalocarratrat = inst => {
  inst.beefalo_carrat = true;
};

export function carratPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  const fn: Lua.fn = () => {
    // Lua 663-692
    const inst = world.newItem(CONFIG.prefab, (...args) => new CarratInstance(...args));
    inst.itemWorld = world;
    inst.AddSoundEmitter();
    MakeCharacterPhysics(inst, CONFIG.mass, CONFIG.radius);
    inst.sprite.resetPresentation({ name: clips[CONFIG.initialClip].name, held: !CONFIG.initialLoop, billboard: true });
    inst.sprite.setFacingRotation(inst.rotation, CONFIG.facings);
    inst.AnimState.DeclareAnimationAssets(CONFIG.animations, world.sprites.archives);
    inst.sprite.setAnimState(inst.AnimState.json, world.sprites.archives);
    bindItemWorld(inst, world);
    inst.world = CreateBrainWorld(inst, { isPassableAtPoint: p => world.rabbitWorld?.isWalkable(p) ?? true });
    inst.animstate = new AnimPlayback(world.scheduler, lengths, event => inst.PushEvent(event));
    inst.AnimState.BindPlayback(inst.animstate);
    inst.AnimState.PlayAnimation(clips[CONFIG.initialClip].name, CONFIG.initialLoop);
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    // Not ported (Lua 694-708,726-751): YOTC event and network race music.
    const item = inst.components.inventoryitem;
    item.nobounce = CONFIG.inventory.nobounce;
    item.canbepickedup = CONFIG.inventory.canbepickedup;
    item.canbepickedupalive = CONFIG.inventory.canbepickedupalive;
    item.SetSinks(CONFIG.inventory.sinks);
    inst._setcolorfn = common_setcolor;
    // Lua 753-765. Not ported (Lua 757): inst:AddComponent("drownable").
    addLocomotor(inst);
    inst.SetStateGraph(i => CarratStateGraph(i, world.scheduler));
    inst.sg.mem.burn_on_electrocute = true;
    inst.SetBrain(i => new CarratBrain(i));
    const eater = addComponent(inst, 'eater', Eater, () => inst.GetTime());
    eater.SetDiet(CONFIG.diet);
    eater.SetStrongStomach(CONFIG.strongStomach);
    // Lua 767-795
    addCookable(inst);
    addComponent(inst, 'homeseeker', HomeSeeker);
    addComponent(inst, 'health', Health, tuning.HEALTH, world.scheduler).murdersound = inst.sounds.death;
    addLoot(inst);
    addComponent(inst, 'combat', Combat).hiteffectsymbol = CONFIG.hitSymbol;
    const burnable = addBurnable(inst, world.scheduler);
    burnable.SetFXLevel(CONFIG.fxLevel);
    burnable.canlight = false;
    burnable.AddBurnFX(...CONFIG.burnFX);
    burnable.SetBurnTime(CONFIG.burnTime);
    inst.components.health.fire_damage_scale = CONFIG.fireScale;
    addPropagator(inst, CONFIG.propagator).acceptsheat = false;
    MakeTinyFreezableCharacter(inst, CONFIG.freezeSymbol);
    // Lua 797-815
    addComponent(inst, 'inspectable', Inspectable);
    addSleeper(inst);
    addComponent(inst, 'tradable', Tradable);
    MakeHauntablePanic(inst);
    MakeFeedableSmallLivestock(inst, tuning.PERISH_TIME, undefined, () => on_dropped(inst));
    inst.GoToSubmerged = go_to_submerged;
    inst.GoToEmerged = go_to_emerged;
    inst.setbeefalocarratrat = setbeefalocarratrat;
    inst.restoredatafromtrap = getcarratfromtrap;
    inst.settrapdata = settrapdata;
    inst.OnSave = common_onsave;
    inst.OnLoad = common_onload;
    inst.onRemove(() => inst.animstate.dispose());
    return inst;
  };
  return {
    [CONFIG.prefab]: {
      fn,
      assets: {
        animationArchive: CONFIG.animations[0],
        bank: CONFIG.bank,
        buildArchives: [CONFIG.build, CONFIG.swap, 'frozen.zip'],
      },
      onSpawned(inst) {
        if (!(inst instanceof CarratInstance)) {
          return;
        }
        world.configureItem(inst);
        if (world.physics) {
          inst.bindPhysics(world.physics, () => inst.getPosition(), true);
        }
        inst.onRemove(
          world.componentUpdates.register({
            OnUpdate(dt) {
              if (inst.status.value !== 'active' || inst.components.inventoryitem.owner) {
                return;
              }
              if (!inst.components.health.IsDead()) {
                inst.brain?.tick(inst.getTime());
                if (inst.components.locomotor?.isUpdating) {
                  inst.components.locomotor.update(dt);
                }
              }
              inst.sg.update(dt);
            },
          }),
        );
      },
    },
  };
}
