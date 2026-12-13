import { SpriteState } from '@dontstarve-web/display';
import { ContainerProxy } from '../../componets/src/container_proxy';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import {
  LunarHailBuildup,
  LUNARHAIL_BUILDUP_DECAY_RATE,
  LUNARHAIL_BUILDUP_DECAY_TICK_TIME,
} from '../../componets/src/lunarhailbuildup';
import { Workable } from '../../componets/src/workable';
import { buildingPlacer, buildingPrefab, SaveBuilding } from './building';
import { containerId, type ShadowContainerInstance } from './chester';
import { addComponent, removeComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import { MAGICIAN_CHEST_CONFIG as CONFIG } from './generated/magician_chest.schema';
import type * as Lua from './generated/magician_chest.schema';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import {
  declareLunarHailBuildup,
  DefaultBurntStructureFn,
  MakeObstaclePhysics,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
  onsaveBurnt,
  WORLD_SCALE,
} from './standardcomponents';
import { spawnStructureLoot, STRUCTURE_LOOT_RECIPES } from './structureLoot';
import { BurnableBinding } from './treeFire';
import type { PrefabWorldContext } from './worldContext';

export const MAGICIAN_CHEST_ID = CONFIG.prefab;
const CLIPS = CONFIG.clips;
const declaration = definitions.animatedBuildings.magician_chest;
export const MAGICIAN_CHEST_PLACER = buildingPlacer(declaration, CONFIG.bank);

type ShadowStorage = ShadowContainerInstance['components']['container'];

export class MagicianChestInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { container_proxy: ContainerProxy<ShadowStorage> };
  declare SoundEmitter: SoundEmitter;

  readonly getShadowContainer: () => ShadowContainerInstance;

  constructor(getShadowContainer: () => ShadowContainerInstance) {
    super(MAGICIAN_CHEST_ID, new SpriteState({ name: CLIPS[CONFIG.idleAnimation].name, held: true, billboard: true }));
    this.getShadowContainer = getShadowContainer;
  }
}

const OnOpen: Lua.OnOpen = inst => {
  if (!inst.hasTag('burnt')) {
    inst.AnimState.PlayAnimation(CLIPS.open.name, false);
    // Lua omits the loop argument. This clip sustains the open pose until the next interaction.
    inst.AnimState.PushAnimation(CLIPS.loop.name, true);
    inst.SoundEmitter.PlaySound(CONFIG.sounds.open);
    inst.SoundEmitter.PlaySound(...CONFIG.sounds.void);
    inst.SoundEmitter.PlaySound(...CONFIG.sounds.curtain);
  }
};

const OnClose: Lua.OnClose = inst => {
  if (!inst.hasTag('burnt')) {
    inst.AnimState.PlayAnimation(CLIPS.close.name, false);
    inst.AnimState.PushAnimation(CLIPS.closed.name, false);
    inst.SoundEmitter.PlaySound(CONFIG.sounds.close);
  }
  inst.SoundEmitter.KillSound(CONFIG.sounds.void[1]);
  inst.SoundEmitter.KillSound(CONFIG.sounds.curtain[1]);
};

const OnHammered: Lua.OnHammered = inst => {
  const burnable = inst.components.burnable;
  if (burnable?.IsBurning()) {
    burnable.Extinguish();
  }
  inst.components.lootdropper?.DropLoot();
  inst.worldServices?.fx?.collapse?.('small', inst.position, CONFIG.collapseMaterial);
  inst.remove();
};

const OnHit: Lua.OnHit = inst => {
  if (!inst.hasTag('burnt')) {
    inst.components.container_proxy?.Close();
    inst.AnimState.PlayAnimation(CLIPS.hit.name, false);
    inst.AnimState.PushAnimation(CLIPS.closed.name, false);
  }
};

const OnBuilt: Lua.OnBuilt = inst => {
  inst.AnimState.PlayAnimation(CLIPS.place.name, false);
  inst.AnimState.PushAnimation(CLIPS.closed.name, false);
  inst.SoundEmitter.PlaySound(CONFIG.sounds.place);
};

const OnSave: Lua.OnSave = (inst, data) => {
  SaveBuilding(inst, data);
  onsaveBurnt(inst, data);
};

const OnLoad: Lua.OnLoad = (inst, data) => {
  if (data?.building?.burnt) {
    inst.components.burnable?.onburnt?.(inst);
  }
};

const AttachShadowContainer: Lua.AttachShadowContainer = inst => {
  inst.components.container_proxy.SetMaster(inst.getShadowContainer().components.container);
};

function NotifyContainerInteraction(inst: MagicianChestInstance, isOpen: boolean): void {
  const master = inst.components.container_proxy.GetMaster()?.inst;
  if (master instanceof PrefabInstance) {
    inst.worldServices?.onContainerInteraction?.({
      buildId: CONFIG.masterContainer,
      containerId: containerId(master),
      isOpen,
      model: inst.transform.model,
    });
  }
}

export function magicianChestPrefabs(world: PrefabWorldContext): {
  readonly [MAGICIAN_CHEST_ID]: PrefabEntityDefinition<MagicianChestInstance>;
} {
  const fn: Lua.fn = () => {
    const { scheduler, fire, getShadowContainer } = world;
    if (!scheduler || !fire || !getShadowContainer) {
      throw new Error("A magician chest needs the world's scheduler, fire effects and shadow storage");
    }
    const inst = new MagicianChestInstance(getShadowContainer);
    inst.BindWorld(world);
    inst.AddSoundEmitter();
    inst.deploySmartRadius = CONFIG.deployRadius * WORLD_SCALE;
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    inst.AnimState.PlayAnimation(CLIPS[CONFIG.idleAnimation].name, false);
    MakeSnowCoveredPristine(inst);
    const proxy = addComponent(inst, 'container_proxy', ContainerProxy<ShadowStorage>, world.getWatchWorldContent);

    addComponent(inst, 'inspectable', Inspectable);
    proxy.SetCanBeOpened(true);
    proxy.SetOnOpenFn(() => {
      OnOpen(inst);
      NotifyContainerInteraction(inst, true);
    });
    proxy.SetOnCloseFn(() => {
      OnClose(inst);
      NotifyContainerInteraction(inst, false);
    });
    addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst), STRUCTURE_LOOT_RECIPES);
    const workable = addComponent(inst, 'workable', Workable<MagicianChestInstance>);
    workable.SetWorkAction(CONFIG.workable.action);
    workable.SetWorkLeft(CONFIG.workable.workLeft);
    workable.SetOnFinishCallback(OnHammered);
    workable.SetOnWorkCallback(OnHit);

    new BurnableBinding(
      inst,
      {
        burnTime: CONFIG.burnable.time,
        fxLevel: CONFIG.burnable.fxLevel,
        propagator: CONFIG.propagator,
        onBurnt() {
          DefaultBurntStructureFn(inst, CLIPS.burnt.name, CONFIG.burntWorkLeft);
          removeComponent(inst, 'burnable');
        },
      },
      { fire, scheduler },
    );

    addComponent(inst, 'hauntable', Hauntable, scheduler).SetHauntValue(CONFIG.hauntValue);
    inst.ListenForEvent('onbuilt', () => OnBuilt(inst));
    MakeSnowCovered(inst);
    const hail = addComponent(
      inst,
      'lunarhailbuildup',
      LunarHailBuildup,
      scheduler,
      LUNARHAIL_BUILDUP_DECAY_TICK_TIME,
      LUNARHAIL_BUILDUP_DECAY_RATE,
    );
    declareLunarHailBuildup(
      inst,
      {
        build: CONFIG.snow.build,
        symbol: CONFIG.snow.symbol,
        source: CONFIG.snow.source,
        buildup: CONFIG.snow.bareHail,
        snowyBuildup: CONFIG.snow.snowyHail,
      },
      hail,
    );
    inst.OnSave = OnSave;
    inst.OnLoad = OnLoad;
    inst.OnLoadPostPass = AttachShadowContainer;
    return inst;
  };

  const { skins, onSpawned } = buildingPrefab(declaration, CONFIG.bank, undefined, fn);
  return {
    [MAGICIAN_CHEST_ID]: {
      fn,
      skins,
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [CONFIG.archive, `${CONFIG.snow.build}.zip`],
        bank: CONFIG.bank,
      },
      minimapIcon: CONFIG.minimapIcon,
      physics: { make: MakeObstaclePhysics, ...CONFIG.physics },
      onSpawned(inst: MagicianChestInstance) {
        onSpawned?.(inst);
        // In a save, the shared storage can be declared after this chest. Resolve it in LoadPostPass.
        if (!inst.saveRecord) {
          AttachShadowContainer(inst);
        }
      },
    },
  };
}
