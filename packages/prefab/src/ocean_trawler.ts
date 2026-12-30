// Scaffold from prefabs/ocean_trawler.lua.
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { createRenderEffect, untrack } from '@dontstarve-web/signals';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { OceanTrawler } from '../../componets/src/oceantrawler';
import { Preserver } from '../../componets/src/preserver';
import { Workable } from '../../componets/src/workable';
import {
  OceanTrawlerStateGraph,
  type OceanTrawlerStateGraph as OceanTrawlerGraph,
} from '../../stategraphs/src/SGoceantrawler';
import { buildingPlacer, buildingPrefab, MakeBuildingContainer, SaveBuilding } from './building';
import { addComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import type * as Lua from './generated/ocean_trawler.schema';
import { OCEAN_TRAWLER_CONFIG as CONFIG } from './generated/ocean_trawler.schema';
import { PrefabInstance } from './prefabInstance';
import {
  DefaultBurntStructureFn,
  MakeHauntableWork,
  MakeInventoryPhysics,
  MakeLargeBurnable,
  MakeLargePropagator,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
  MakeWaterObstaclePhysics,
  onloadBurnt,
  onsaveBurnt,
} from './standardcomponents';
import { spawnStructureLoot } from './structureLoot';
import type { PrefabWorldContext } from './worldContext';
import { SpawnPrefab } from './SpawnPrefab';

export const OCEAN_TRAWLER_ID = CONFIG.prefab;
const DECLARATION = definitions.animatedBuildings[OCEAN_TRAWLER_ID];
const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));

/** Lua 191: MakePlacer("ocean_trawler_kit_placer", "ocean_trawler", "ocean_trawler", "idle"). */
export const OCEAN_TRAWLER_PLACER = buildingPlacer(DECLARATION, CONFIG.bank);

/** The inst ocean_trawler.lua's fn returns. */
export class OceanTrawlerInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { oceantrawler: OceanTrawler; preserver: Preserver };
  declare sg: OceanTrawlerGraph;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;

  // conventions-allow instance-method: AnimState:GetSkinBuild; the skin is named as its build.
  GetSkinBuild(): string | undefined {
    return this.skinId;
  }
}

/** Lua 9-13: `local function onsave`; the building save shape keeps data.burnt as building.burnt. */
const onsave: Lua.onsave = (inst, data) => {
  SaveBuilding(inst, data);
  // Lua 10-12
  onsaveBurnt(inst, data);
};

/** Lua 15-19: `local function onload`. */
const onload: Lua.onload = (inst, data) => {
  // Lua 16-18
  onloadBurnt(inst, data);
};

/** Lua 21-23: `local function onopen`. */
const onopen: Lua.onopen = inst => {
  // Lua 22: inst.SoundEmitter:PlaySound("monkeyisland/trawlingpole/open")
  inst.SoundEmitter!.PlaySound('monkeyisland/trawlingpole/open');
};

/** Lua 25-27: `local function onclose`. */
const onclose: Lua.onclose = inst => {
  // Lua 26: inst.SoundEmitter:PlaySound("monkeyisland/trawlingpole/close")
  inst.SoundEmitter!.PlaySound('monkeyisland/trawlingpole/close');
};

/** Lua 29-31: `local function onbuilt`. */
const onbuilt: Lua.onbuilt = inst => {
  // Lua 30: inst.sg:GoToState("place")
  inst.sg.goToState('place');
};

/** Lua 33-48: `local function ondeath`. */
const ondeath: Lua.ondeath = inst => {
  // Lua 34-36: SpawnPrefab("collapse_small") at its position, SetMaterial("wood")
  SpawnPrefab('collapse_small', inst.position)?.SetMaterial('wood');
  // Lua 38-41
  inst.components.container?.DropEverything(inst.getPosition());
  // Lua 43-45
  inst.components.oceantrawler.ReleaseOverflowFish();
  // Lua 47: inst:Remove()
  inst.remove();
};

/** Lua 50-53: `local function onhammered`. */
const onhammered: Lua.onhammered = inst => {
  // Lua 51: inst.components.lootdropper:DropLoot()
  inst.components.lootdropper!.DropLoot();
  // Lua 52: ondeath(inst)
  ondeath(inst);
};

/** Lua 55-73: `local function onburnt`. */
const onburnt: Lua.onburnt = inst => {
  // Lua 58
  const pos = inst.getPosition();
  const container = inst.components.container!;
  const spawn = spawnStructureLoot(inst);
  // Lua 59-70: the loot of the fish it holds; the items it takes that are ported have no lootdropper.
  for (let i = 1; i <= container.GetNumSlots(); i++) {
    const item = container.GetItemInSlot(i);
    const lootdropper = (item?.components as { lootdropper?: Pick<LootDropper, 'GenerateLoot'> } | undefined)
      ?.lootdropper;
    if (lootdropper !== undefined) {
      for (const v of lootdropper.GenerateLoot()) {
        spawn(v, pos);
      }
    }
  }
  // Lua 72: DefaultBurntStructureFn(inst)
  DefaultBurntStructureFn(inst);
};

/** Lua 75-77: `local function onhit`. */
const onhit: Lua.onhit = inst => {
  // Lua 76: inst.sg:GoToState("hit")
  inst.sg.goToState('hit');
};

/** Lua 79-88: `local function GetStatus`. */
const GetStatus: Lua.GetStatus = inst => {
  // Lua 80-81: the component is never removed.
  const { oceantrawler } = inst.components;
  // Lua 83-87
  if (oceantrawler.HasFishEscaped()) {
    return 'ESCAPED';
  }
  if (oceantrawler.IsLowered()) {
    return 'LOWERED';
  }
  return oceantrawler.HasCaughtItem() ? 'CAUGHT' : 'GENERIC';
};

/** Lua 90-97: `local function FishPreserverRate`. */
const FishPreserverRate: Lua.FishPreserverRate = (inst, item) =>
  // Lua 91-96
  inst.components.oceantrawler.IsLowered() && item?.hasTag('fish') ? CONFIG.loweredPerishRate : undefined;

/** Lua 99-187: `local function fn`. */
function fn(world: PrefabWorldContext, sprites: SpriteResources): OceanTrawlerInstance {
  // Lua 100-106: CreateEntity with its Transform, AnimState, SoundEmitter and MiniMapEntity
  const inst = new OceanTrawlerInstance(
    OCEAN_TRAWLER_ID,
    new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, held: true, billboard: true }),
  );
  inst.BindWorld(world);
  inst.AddSoundEmitter();
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());

  // Lua 108: inst.AnimState:AddOverrideBuild("splash_water_rot")
  inst.AnimState.AddOverrideBuild(CONFIG.overrideBuild);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  // Lua 109-111; `snow` is MakeSnowCoveredPristine's.
  for (const { symbol, build, source } of CONFIG.symbolOverrides) {
    if (symbol !== 'snow') {
      inst.AnimState.OverrideSymbol(symbol, build, source);
    }
  }
  // Lua 113
  inst.minimap.SetIcon(CONFIG.minimapIcon);
  // Lua 115-116
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 118-119
  inst.physicsRadiusOverride = CONFIG.physicsRadiusOverride;
  inst.deployExtraSpacing = dstUnitsToWorld(CONFIG.deployExtraSpacing);
  // Lua 121-122
  MakeInventoryPhysics(inst);
  MakeWaterObstaclePhysics(inst, ...CONFIG.waterObstacle, 0.75);
  // Lua 123
  MakeSnowCoveredPristine(inst);
  // Lua 125-127: the bank and build are the definition's.
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name);
  // Not ported (Lua 129): scrapbook_specialinfo, the scrapbook's.
  // Not ported (Lua 131-135): single simulation.

  // Lua 137
  inst.ListenForEvent('onbuilt', () => onbuilt(inst));

  // Lua 180-181, before the container: MakeBuildingContainer registers the loaded slots before it calls OnLoad.
  inst.OnSave = (_inst, data) => onsave(inst, data);
  inst.OnLoad = (_inst, data) => onload(inst, data);
  // Lua 139-144
  const container = MakeBuildingContainer(inst, OCEAN_TRAWLER_ID, world);
  container.onopenfn = () => onopen(inst);
  container.onclosefn = () => onclose(inst);
  container.skipclosesnd = true;
  container.skipopensnd = true;
  inst.onRemove(container.ListenForItemEvents());

  // Lua 146-147
  addComponent(inst, 'inspectable', Inspectable).getstatus = (_inst, viewer) => GetStatus(inst, viewer);
  // Lua 149
  addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst));
  // Lua 151
  inst.ListenForEvent('death', () => ondeath(inst));
  // Lua 153-154
  addComponent(inst, 'preserver', Preserver).SetPerishRateMultiplier((_inst, item) =>
    FishPreserverRate(inst, item as ItemEntity),
  );
  // Lua 156-160
  const workable = addComponent(inst, 'workable', Workable);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnFinishCallback((_inst, worker) => onhammered(inst, worker));
  workable.SetOnWorkCallback((_inst, hitter) => onhit(inst, hitter));
  // Lua 162-163
  addComponent(inst, 'oceantrawler', OceanTrawler);
  inst.SetStateGraph(() => OceanTrawlerStateGraph(inst));
  // Lua 165-167
  MakeLargeBurnable(inst);
  MakeLargePropagator(inst);
  inst.components.burnable!.SetOnBurntFn(() => onburnt(inst));
  // Lua 169
  MakeHauntableWork(inst);
  // Lua 174
  MakeSnowCovered(inst);

  // The engine pauses the AnimState of a sleeping entity.
  let shownStatus = inst.status.value;
  inst.onRemove(
    createRenderEffect(() => {
      const status = inst.status.get();
      if (status === shownStatus) {
        return;
      }
      shownStatus = status;
      untrack(() => {
        if (status === 'asleep') {
          inst.animstate.pause();
        } else if (status === 'active') {
          inst.animstate.resume();
        }
      });
    }),
  );
  return inst;
}

/** Lua 189: Prefab("ocean_trawler", fn, assets). */
export function oceanTrawlerPrefabs(world: PrefabWorldContext) {
  return {
    [OCEAN_TRAWLER_ID]: {
      ...buildingPrefab(DECLARATION, CONFIG.bank, undefined, (_position, sprites) => fn(world, sprites)),
      // Lua 1-7, and MakeSnowCoveredPristine's OverrideSymbol("snow", "snow", "snow").
      assets: {
        animationArchive: CONFIG.archives[0],
        buildArchives: [...CONFIG.archives, 'snow.zip'],
        bank: CONFIG.bank,
      },
      physics: { declared: true as const },
    },
  };
}
