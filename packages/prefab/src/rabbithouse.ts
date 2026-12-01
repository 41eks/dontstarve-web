import { prefabDisplay, SpriteState, type SpriteResources } from '@dontstarve-web/display';
import {
  createEffect,
  createMemo,
  createRenderEffect,
  createSignal,
  readonlySignal,
  untrack,
  WorldContentKey,
  type ReadonlySignal,
} from '@dontstarve-web/signals';
import { WorldSettingsTimer } from '../../componets/src/atriumGateSignatures';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import {
  LunarHailBuildup,
  LUNARHAIL_BUILDUP_DECAY_RATE,
  LUNARHAIL_BUILDUP_DECAY_TICK_TIME,
} from '../../componets/src/lunarhailbuildup';
import { Spawner, type SpawnerChild } from '../../componets/src/spawner';
import { Workable } from '../../componets/src/workable';
import { buildingPlacer, buildingPrefab, SaveBuilding, type BuildingDeclaration } from './building';
import { addComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import {
  RABBITHOUSE_CONFIG,
  type fn as Fn,
  type getstatus as GetStatusFn,
  type OnAcidRainingChanged as OnAcidRainingChangedFn,
  type onbuilt as OnBuiltFn,
  type onburntup as OnBurntUpFn,
  type onhammered as OnHammeredFn,
  type onhit as OnHitFn,
  type onignite as OnIgniteFn,
  type oninit as OnInitFn,
  type onload as OnLoadFn,
  type onsave as OnSaveFn,
  type OnStopCaveDay as OnStopCaveDayFn,
  type onstopcavedaydoortask as OnStopCaveDayDoorTaskFn,
  type onvacate as OnVacateFn,
  type SpawnCheckCaveDay as SpawnCheckCaveDayFn,
} from './generated/rabbithouse.schema';
import {
  createArchiveEntity,
  PrefabInstance,
  type EntityTask,
  type PrefabComponents,
  type PrefabEntityDefinition,
} from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import {
  declareLunarHailBuildup,
  DefaultBurntStructureFn,
  LUNARHAIL_SNOW_SYMBOLS,
  MakeObstaclePhysics,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
  onloadBurnt,
  onsaveBurnt,
} from './standardcomponents';
import { spawnStructureLoot, STRUCTURE_LOOT_RECIPES } from './structureLoot';
import { BurnableBinding } from './treeFire';
import type { PrefabWorldContext } from './worldContext';

export const RABBITHOUSE_ID = 'rabbithouse' as const;
const CONFIG = RABBITHOUSE_CONFIG;
/** The clips of the rabbithouse bank, from rabbit_house.zip's anim.bin. */
const CLIPS = CONFIG.clips;
/** The clips of the yule skin's rabbithouse_glowfx bank, from that skin archive's anim.bin. */
const GLOW_CLIPS = CONFIG.glow.clips;
export const RABBITHOUSE_GLOW_FX_ID = CONFIG.glow.prefab;
/** skinprefabs.lua's rabbithouse skins, as recorded: each init_fn is rabbithouse_init_fn's basic_init_fn SetSkin. */
export const RABBITHOUSE_SKIN_ARCHIVES: Readonly<Record<string, string>> = CONFIG.skins;
/** SKIN_FX_PREFAB: the skins whose rabbithouse_init_fn spawns the glow fx child. */
const GLOW_SKINS: readonly string[] = CONFIG.glow.skins;
const declaration: BuildingDeclaration = {
  ...definitions.animatedBuildings.rabbithouse,
  archive: CONFIG.archive,
  idleAnimation: CONFIG.idleAnimation,
  skinArchives: RABBITHOUSE_SKIN_ARCHIVES,
};
/** MakePlacer("rabbithouse_placer", "rabbithouse", "rabbit_house", "idle"). */
export const RABBITHOUSE_PLACER = buildingPlacer(declaration, CONFIG.bank);

/**
 * The child spawner.lua manages: bunnyman, with the components onvacate reads. bunnyman is not ported, so no child is
 * ever spawned (see SpawnPrefab below).
 */
export interface RabbitHouseChild extends SpawnerChild {
  readonly components: {
    readonly health?: { SetPercent(percent: number): void; IsDead(): boolean };
    readonly drownable?: { CheckDrownable(): void };
  };
  PushEvent(event: 'onvacatehome', data: undefined): void;
}

/** rabbithouse_yule_glow_fx.lua glowfn's inst: an FX child that never saves. */
export class RabbitHouseGlowFxInstance extends PrefabInstance {}

/** rabbithouse.lua fn's inst, with the fields the Lua sets on it. */
export class RabbitHouseInstance extends PrefabInstance {
  declare readonly components: PrefabComponents & {
    lootdropper: LootDropper;
    workable: Workable<RabbitHouseInstance>;
    spawner: Spawner<RabbitHouseChild>;
    worldsettingstimer: WorldSettingsTimer;
    inspectable: Inspectable;
    lunarhailbuildup: LunarHailBuildup;
    hauntable: Hauntable;
  };
  declare SoundEmitter: SoundEmitter;
  doortask?: EntityTask;
  inittask?: EntityTask;
  /** rabbithouse_init_fn's SKIN_FX_PREFAB child. */
  glow_fx?: RabbitHouseGlowFxInstance;
  /** getstatus reads it; nothing in rabbithouse.lua sets it, so it stays nil. */
  lightson?: boolean;
  /** TheWorld.state.iscaveday and isacidraining, for SpawnCheckCaveDay's watchers. */
  iscaveday?: ReadonlySignal<boolean>;
  isacidraining?: ReadonlySignal<boolean>;
}

/**
 * SpawnPrefab(inst.components.spawner.childname): bunnyman is not ported, so, as Lua's SpawnPrefab of a prefab that does
 * not exist, it gives nil.
 */
function SpawnPrefab(_childname: string | undefined): RabbitHouseChild | undefined {
  return undefined;
}

const getstatus: GetStatusFn = inst => {
  if (inst.hasTag('burnt')) {
    return 'BURNT';
  }
  return inst.lightson && inst.components.spawner !== undefined && inst.components.spawner.IsOccupied()
    ? 'FULL'
    : undefined;
};

/** Its commented-out sounds are not ported. */
const onvacate: OnVacateFn = (inst, child) => {
  if (!inst.hasTag('burnt')) {
    if (child) {
      child.components.health?.SetPercent(1);
      child.PushEvent('onvacatehome', undefined);

      const drownable = child.components.drownable;
      if (drownable) {
        drownable.CheckDrownable();
      }
    }
  }
};

/** SpawnPrefab("collapse_big") with fx:SetMaterial("wood"). */
const onhammered: OnHammeredFn = inst => {
  if (inst.components.burnable !== undefined && inst.components.burnable.IsBurning()) {
    inst.components.burnable.Extinguish();
  }
  if (inst.doortask !== undefined) {
    inst.doortask.Cancel();
    inst.doortask = undefined;
  }
  if (inst.components.spawner !== undefined && inst.components.spawner.IsOccupied()) {
    inst.components.spawner.ReleaseChild();
  }
  inst.components.lootdropper.DropLoot();
  inst.worldServices?.fx?.collapse?.('big', inst.position, 'wood');
  inst.remove();
};

/** PushAnimation("idle") passes no loop; the idle fn plays looping, so it is pushed looping. */
const onhit: OnHitFn = inst => {
  if (!inst.hasTag('burnt')) {
    inst.AnimState.PlayAnimation(CLIPS.hit.name);
    inst.AnimState.PushAnimation(CLIPS.idle.name, true);

    if (inst.glow_fx !== undefined) {
      inst.glow_fx.AnimState.PlayAnimation(GLOW_CLIPS.hit.name);
      inst.glow_fx.AnimState.PushAnimation(GLOW_CLIPS.idle.name, CONFIG.glow.loop);
    }
  }
};

const onstopcavedaydoortask: OnStopCaveDayDoorTaskFn = inst => {
  inst.doortask = undefined;
  inst.components.spawner.ReleaseChild();
};

const OnStopCaveDay: OnStopCaveDayFn = inst => {
  if (!inst.hasTag('burnt') && inst.components.spawner.IsOccupied()) {
    if (inst.doortask !== undefined) {
      inst.doortask.Cancel();
    }
    inst.doortask = inst.DoTaskInTime(1 + Math.random() * 2, onstopcavedaydoortask);
  }
};

const OnAcidRainingChanged: OnAcidRainingChangedFn = (inst, isacidraining) => {
  if (!isacidraining && !inst.iscaveday?.value) {
    OnStopCaveDay(inst);
  }
};

/**
 * inst:WatchWorldState(name, fn): fn runs with the new value each time the world state changes, until the inst is
 * removed. worldstate.lua's SetVariable(name, value, togglename) also pushes "start"/"stop"..togglename as the value
 * turns true or false: `only` keeps the one change such a watch ("stopcaveday") follows.
 */
function WatchWorldState(
  inst: RabbitHouseInstance,
  state: ReadonlySignal<boolean> | undefined,
  fn: (inst: RabbitHouseInstance, value: boolean) => void,
  only?: boolean,
): void {
  if (!state) {
    return;
  }
  let previous = state.value;
  inst.onRemove(
    createEffect(() => {
      const value = state.get();
      if (value !== previous) {
        previous = value;
        if (only === undefined || value === only) {
          untrack(() => fn(inst, value));
        }
      }
    }),
  );
}

const SpawnCheckCaveDay: SpawnCheckCaveDayFn = inst => {
  inst.inittask = undefined;
  // WatchWorldState("stopcaveday", OnStopCaveDay): iscaveday turning false.
  WatchWorldState(inst, inst.iscaveday, OnStopCaveDay, false);
  WatchWorldState(inst, inst.isacidraining, OnAcidRainingChanged);
  if (inst.components.spawner !== undefined && inst.components.spawner.IsOccupied()) {
    if (!inst.iscaveday?.value || (inst.components.burnable !== undefined && inst.components.burnable.IsBurning())) {
      inst.components.spawner.ReleaseChild();
    }
  }
};

const oninit: OnInitFn = inst => {
  inst.inittask = inst.DoTaskInTime(Math.random(), SpawnCheckCaveDay);
  if (
    inst.components.spawner !== undefined &&
    inst.components.spawner.child === undefined &&
    inst.components.spawner.childname !== undefined &&
    !inst.components.spawner.IsSpawnPending()
  ) {
    const child = SpawnPrefab(inst.components.spawner.childname);
    if (child !== undefined) {
      inst.components.spawner.TakeOwnership(child);
      inst.components.spawner.GoHome(child);
    }
  }
};

/** data.burnt is this project's building.burnt; every building record carries `building`. */
const onsave: OnSaveFn = (inst, data) => {
  SaveBuilding(inst, data);
  onsaveBurnt(inst, data);
};

const onload: OnLoadFn = (inst, data) => {
  onloadBurnt(inst, data);
};

/**
 * PushAnimation("idle") passes no loop; the idle fn plays looping, so it is pushed looping. SoundEmitter:PlaySound(
 * "dontstarve/common/rabbit_hutch_craft") is not ported: sound.ts does not map it.
 */
const onbuilt: OnBuiltFn = inst => {
  inst.AnimState.PlayAnimation(CLIPS.place.name);
  inst.AnimState.PushAnimation(CLIPS.idle.name, true);
};

const onburntup: OnBurntUpFn = inst => {
  if (inst.doortask !== undefined) {
    inst.doortask.Cancel();
    inst.doortask = undefined;
  }
  if (inst.inittask !== undefined) {
    inst.inittask.Cancel();
    inst.inittask = undefined;
  }
  if (inst.glow_fx !== undefined) {
    removeGlowFx(inst);
  }
};

const onignite: OnIgniteFn = inst => {
  if (inst.components.spawner !== undefined && inst.components.spawner.IsOccupied()) {
    inst.components.spawner.ReleaseChild();
  }
};

/** The glow child is attached while it exists; FxAttachments shows it while its own display is active. */
const GLOW_SHOWN = readonlySignal(createSignal(true));

/** inst.glow_fx:Remove() and inst.glow_fx = nil. */
function removeGlowFx(inst: RabbitHouseInstance): void {
  inst.sprite.detachFx(RABBITHOUSE_GLOW_FX_ID);
  inst.glow_fx!.remove();
  inst.glow_fx = undefined;
}

/**
 * rabbithouse.lua fn, and the rabbithouse_init_fn / rabbithouse_clear_fn its skins run after it. `sprites` is the
 * manager's shared resource cache.
 */
function MakeRabbitHouse(world: PrefabWorldContext, sprites: SpriteResources): { fn: Fn } {
  /**
   * rabbithouse_yule_glow_fx.lua glowfn, for rabbithouse_init_fn's SpawnPrefab(skin_fx[1]) and
   * entity:SetParent(inst.entity): the glow is constructed as the house's child, so it sleeps and wakes with the house.
   * That is why it takes the parent, which the Lua glowfn() does not. Its bank is in the skin's archive (glowfn declares
   * no assets), its build the base rabbit_house.
   */
  const glowfn = (parent: RabbitHouseInstance): RabbitHouseGlowFxInstance => {
    const clip = { name: CONFIG.glow.idleAnimation, billboard: true };
    const inst = new RabbitHouseGlowFxInstance(RABBITHOUSE_GLOW_FX_ID, new SpriteState(clip), undefined, parent.status);
    const source = sprites.archive(
      {
        animationArchive: CONFIG.glow.archive,
        buildArchives: [CONFIG.glow.buildArchive],
        bank: CONFIG.glow.bank,
      },
      { dynamicParent: true, pickable: false },
    );
    createArchiveEntity(RABBITHOUSE_GLOW_FX_ID, source, { ...clip, instance: inst }, RABBITHOUSE_GLOW_FX_ID, glow => {
      glow.sprite.setLightOverride(CONFIG.glow.lightOverride);
      // SetFinalOffset(1): attached at sortLayer 2, in front of the house at the same foot.
      for (const tag of CONFIG.glow.tags) {
        glow.addTag(tag);
      }
      glow.persists = CONFIG.glow.persists;
      // OverrideItemSkinSymbol("glow", build_name, "glow", inst.GUID, "rabbit_house"): under the house's skin the glow
      // takes only this symbol from the skin build.
      glow.sprite.setSkinSource({
        art: sprites.archives,
        archives: RABBITHOUSE_SKIN_ARCHIVES,
        symbols: CONFIG.glow.skinSymbols,
      });
    });
    return inst;
  };

  /** rabbithouse_init_fn after basic_init_fn's SetSkin (the house's skinId): the skin's glow fx, unless burnt. */
  const rabbithouse_init_fn = (inst: RabbitHouseInstance, build_name: string): void => {
    if (!inst.hasTag('burnt') && GLOW_SKINS.includes(build_name)) {
      const glow = glowfn(inst);
      inst.glow_fx = glow;
      inst.AddChild(glow);
      glow.skinId = build_name;
      inst.sprite.attachFx(RABBITHOUSE_GLOW_FX_ID, {
        sprite: glow.sprite,
        display: prefabDisplay(glow.transform.model)!,
        active: GLOW_SHOWN,
        sortLayer: CONFIG.glow.finalOffset > 0 ? 2 : 0,
      });
    }
  };

  /** rabbithouse_clear_fn after basic_clear_fn's SetBuild back to rabbit_house. */
  const rabbithouse_clear_fn = (inst: RabbitHouseInstance): void => {
    if (inst.glow_fx !== undefined) {
      removeGlowFx(inst);
    }
  };

  const fn: Fn = () => {
    const { fire, scheduler } = world;
    if (!fire || !scheduler) {
      throw new Error("A rabbithouse needs the world's fire effects and scheduler");
    }
    const burnEnvironment: { fire: NonNullable<PrefabWorldContext['fire']>; scheduler: GameTimeScheduler } = {
      fire,
      scheduler,
    };
    // AnimState:PlayAnimation("idle", true); SetBank / SetBuild come from the definition's assets.
    const inst = new RabbitHouseInstance(
      RABBITHOUSE_ID,
      new SpriteState({ name: CLIPS[CONFIG.idleAnimation].name, billboard: true }),
    );
    inst.BindWorld(world);
    inst.BindScheduler(scheduler);
    // inst.entity:AddLight(): SetFalloff / SetIntensity / SetRadius / SetColour, then Enable(false). Nothing in the
    // file enables it (lightson is never set), so the light stays off: inst.light is not set.
    inst.AddSoundEmitter();
    // MakeObstaclePhysics(inst, 1): the definition's physics builds the body; its blocker tag is the first below.
    // MiniMapEntity:SetIcon: the definition's minimapIcon.

    for (const tag of CONFIG.tags) {
      if (tag !== CONFIG.snow.tag) {
        inst.addTag(tag);
      }
    }
    MakeSnowCoveredPristine(inst);

    addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst), STRUCTURE_LOOT_RECIPES);
    const workable = addComponent(inst, 'workable', Workable<RabbitHouseInstance>);
    workable.SetWorkAction(CONFIG.workable.action);
    workable.SetWorkLeft(CONFIG.workable.workLeft);
    workable.SetOnFinishCallback(onhammered);
    workable.SetOnWorkCallback(onhit);

    const spawner = addComponent(
      inst,
      'spawner',
      Spawner<RabbitHouseChild>,
      scheduler,
      (): RabbitHouseChild | undefined => SpawnPrefab(inst.components.spawner.childname),
      0,
    );
    // WorldSettings_Spawner_SpawnDelay(inst, RABBITHOUSE_SPAWN_TIME, RABBITHOUSE_ENABLED) adds worldsettingstimer and
    // switches the spawner to its Spawner_SpawnDelay timer; that external timer is not ported, so the spawner keeps its
    // own, which Configure starts and CancelSpawning stops as with the external one.
    addComponent(inst, 'worldsettingstimer', WorldSettingsTimer);
    spawner.Configure(CONFIG.spawner.childname, CONFIG.spawner.delay);
    spawner.onvacate = child => onvacate(inst, child);
    spawner.CancelSpawning();

    addComponent(inst, 'inspectable', Inspectable).getstatus = () => getstatus(inst);

    MakeSnowCovered(inst);
    // MakeSnowCovered's MakeLunarHailBuildup; its UpdateLunarHailBuildup is the display's, from the declared symbols.
    const hail = addComponent(
      inst,
      'lunarhailbuildup',
      LunarHailBuildup,
      scheduler,
      LUNARHAIL_BUILDUP_DECAY_TICK_TIME,
      LUNARHAIL_BUILDUP_DECAY_RATE,
    );
    declareLunarHailBuildup(inst, LUNARHAIL_SNOW_SYMBOLS, hail);
    // SetLunarHailBuildupAmountLarge.
    hail.SetTotalWorkAmount(CONFIG.lunarHail.totalWork);
    hail.SetMoonGlassAmount(CONFIG.lunarHail.moonGlass);

    // MakeMediumBurnable(inst, nil, nil, true) and MakeLargePropagator. The structure's DefaultBurnFn /
    // DefaultExtinguishFn change nothing; RemoveComponent("burnable") is the binding's.
    const burn = new BurnableBinding(
      inst,
      {
        burnTime: CONFIG.burnable.burnTime,
        fxLevel: CONFIG.burnable.fxLevel,
        propagator: CONFIG.propagator,
        onBurnt: () => {
          DefaultBurntStructureFn(inst);
          burn.dispose();
        },
      },
      burnEnvironment,
    );
    inst.onRemove(() => burn.dispose());
    inst.ListenForEvent('burntup', () => onburntup(inst));
    inst.ListenForEvent('onignite', () => onignite(inst));

    inst.OnSave = onsave;
    inst.OnLoad = onload;

    inst.ListenForEvent('onbuilt', () => onbuilt(inst));
    inst.inittask = inst.DoTaskInTime(0, oninit);
    // TheWorld.state.iscaveday (the cave phase is the clock's) and isacidraining, for SpawnCheckCaveDay.
    const cleanup = (stop: () => void) => inst.onRemove(stop);
    const cycle = world.getWatchWorldContent?.(WorldContentKey.Cycle, cleanup);
    if (cycle) {
      const iscaveday = createMemo(() => cycle.get() === 'day');
      inst.onRemove(() => iscaveday.dispose());
      inst.iscaveday = iscaveday;
    }
    inst.isacidraining = world.getWatchWorldContent?.(WorldContentKey.IsAcidRaining, cleanup);

    // MakeHauntableWork(inst): its work callback is commented out in Lua, so the haunt returns false.
    const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
    hauntable.SetCooldown(CONFIG.hauntable.cooldown);
    hauntable.SetOnHauntFn(() => false);

    // inst.OnPreLoad = OnPreLoad: WorldSettings_Spawner_PreLoad moves an old save's spawner.nextspawntime into
    // worldsettingstimer; a project record has no spawner state (bunnyman is not ported), so it is not assigned.

    // rabbithouse_init_fn / rabbithouse_clear_fn, which run when the skin is set after fn (and clear before a reskin).
    // A render effect, as the engine applies the skin within SpawnPrefab: before a save's OnLoad, whose burnt onburnt
    // then removes the glow through burntup.
    let skin: string | undefined;
    inst.onRemove(
      createRenderEffect(() => {
        const next = inst.sprite.skinId.get();
        if (next === skin) {
          return;
        }
        untrack(() => {
          if (skin !== undefined) {
            rabbithouse_clear_fn(inst);
          }
          skin = next;
          if (next !== undefined) {
            rabbithouse_init_fn(inst, next);
          }
        });
      }),
    );
    return inst;
  };
  return { fn };
}

/** The Prefab rabbithouse.lua returns; the placer is the building placer above. */
export function rabbitHousePrefabs(world: PrefabWorldContext): {
  readonly [RABBITHOUSE_ID]: PrefabEntityDefinition<RabbitHouseInstance>;
} {
  let house: ReturnType<typeof MakeRabbitHouse> | undefined;
  const fn = (_position: unknown, sprites: SpriteResources) => (house ??= MakeRabbitHouse(world, sprites)).fn();
  // The shared building's skins and spawn-time targets; its assets name one build archive, and the house needs two.
  const { skins, onSpawned } = buildingPrefab(declaration, CONFIG.bank, undefined, fn, world);
  return {
    [RABBITHOUSE_ID]: {
      fn,
      // The archive holds the bank and build; MakeSnowCoveredPristine's OverrideSymbol("snow", "snow", "snow") is snow.zip.
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [CONFIG.archive, `${CONFIG.snow.build}.zip`],
        bank: CONFIG.bank,
      },
      skins,
      // MakeObstaclePhysics(inst, 1); its blocker tag is fn's.
      physics: { make: MakeObstaclePhysics, radius: CONFIG.physics.radius, height: CONFIG.physics.height },
      onSpawned,
      // MiniMapEntity:SetIcon("rabbit_house.png").
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}
