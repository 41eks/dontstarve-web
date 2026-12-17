// src/main.ts
import { IsPassableAtPoint } from '@dontstarve-web/prefab/walkablePlatformMap';
import './style.css';
import {
  INVENTORY_RECIPES,
  equipmentSlotAddress,
  mountGameUi,
  openCharacterSelection,
  SanityVignette,
  type GameUiEventMap,
  slotTransferController,
} from '@dontstarve-web/ui';
import { PointerRaycaster } from '@dontstarve-web/stategraphs';
import { PlayerActionFilter } from '@dontstarve-web/stategraphs/actions';
import { turfMap } from './building';
import { TILE_SIZE } from '@dontstarve-web/prefab/tile';
import { SetAutopaused } from './autopause';
import { registerFrontTask } from './animate';
import { bindPinControls, input } from './InputManager';
import { view, actionEvents, screenProjection } from './view';
import { followCamera } from './camera';
import { backpackContainerId } from '@dontstarve-web/inventory';
import { player, playerBody, playerInstance, playerPhysics } from './player';
import {
  OnNewSpawn,
  OnPlayerJoined,
  hasPlayerInventory,
  OnHeavyLiftingDirty,
  playBuild,
} from '@dontstarve-web/prefab/player_common';
import { createEquipmentViews } from '@dontstarve-web/prefab/equipmentVisual';
import { getHandEquipmentDefinition } from '@dontstarve-web/prefab/handEquipment';
import { cursorUi, renderer, scene } from './universal';
import { SendLightningStrike } from '@dontstarve-web/prefab/lightning';
import { DstLightingRenderer } from '@dontstarve-web/display';
import { executeDebugCommand } from './debugCommands';
import { createScreenFade } from './screenFade';
import { itemWorld } from './prefabWorld';
import { isManagedBuildingId } from './placeableBuilding';
import { createInventoryStore } from './inventory';
import { locomotor, startScene, worldState } from './scene';
import { WortoxPlayer } from '../packages/prefab/src/wortoxPlayer';
import { createApplicationBindings } from './applicationBindings';
import { PlayerSpawner } from '../packages/componets/src/playerspawner';
import { storeReroll, finishReroll } from './save/reroll';
import { withMigration } from './save/migration';
import { initialSave, isReroll } from './save/initialSave';
import { SAVE_CATALOG } from './save/catalog';
import { serializeSave } from './save/serialize';
import { downloadClusterSave } from './save/download';
import { inventoryReceiveEffect } from './inventoryReceive';
import { createInventorySlotItem } from './inventorySlotItem';
import { playerStats, playerGhostMode, setPlayerSanityPercent } from './playerStats';
import { loadAnimationArchive } from '@dontstarve-web/animation/animationAssets';
import { createEffect, createRenderEffect, untrack, watchSignal } from '@dontstarve-web/signals';
import { loadSavedInventory } from './save/inventoryState';

// Independent startup loads begin together; each is awaited where it is first needed.
const animRoot = `${import.meta.env.BASE_URL}dst/data/anim`;
void loadAnimationArchive('vig.zip', animRoot).catch(() => undefined);
const lightingReady = DstLightingRenderer.create(renderer, `${import.meta.env.BASE_URL}dst/data/images/colour_cubes`, {
  sanityPercent: playerStats.sanity.percent,
  lunacyMode: playerStats.sanity.lunacyMode,
  // player_classified pushes isghostmode into playervision:SetGhostVision.
  ghostVision: playerGhostMode,
});
input.setBlocked(true);

const gameUi = mountGameUi({ assetBaseUrl: `${import.meta.env.BASE_URL}dst/data/ui/` });
gameUi.inventoryBar.player = playerInstance.prefab;
gameUi.mapControls.addEventListener('game:map-toggle', event => {
  gameUi.minimap.setOpen(event.detail.isOpen);
});
// MapScreen registers SetAutopaused(true) on open and releases it on destroy; M/Esc close it too.
let mapAutopaused = false;
gameUi.minimap.addEventListener('game:map-state', event => {
  const { isOpen, autopaused } = event.detail;
  gameUi.mapControls.setMapOpen(isOpen);
  cursorUi.setWorldCovered(isOpen);
  input.setBlocked(isOpen);
  if (autopaused !== mapAutopaused) {
    SetAutopaused(autopaused);
    mapAutopaused = autopaused;
  }
});
// StatusDisplays listens to the player's stat delta events; statusHud.dispose() removes the listeners.
gameUi.statusHud.setOwner(playerInstance);
export const inventory = createInventoryStore(itemWorld);
const inventorySlotItem = createInventorySlotItem(inventory);
export const handEquipment = inventory.handEquipment;
export const headEquipment = inventory.headEquipment;
export const bodyEquipment = inventory.bodyEquipment;
// The player inst is the inventory's owner and every action's doer.
playerInstance.components.inventory = inventory;
inventory.bindActor(playerInstance);
const playerSanity = playerStats.sanity;
const handPointer = view.mouseActions?.pointer ?? new PointerRaycaster(view);
const bodySlotAddress = equipmentSlotAddress('body');

window.addEventListener('contextmenu', event => {
  event.preventDefault();
});

// equippable:Equip(owner): each equipped inst draws on its own slot of the player's sprite.
playerInstance.OpenEquipmentView = createEquipmentViews(playerInstance, playerInstance.equipmentPresentation);
// The cursor shows the held item's action; the backpack panel follows the worn backpack.
let shownHandEquipment = inventory.handEquipment.value;
createRenderEffect(() => {
  const equipment = inventory.handEquipment.get();
  if (equipment === shownHandEquipment) {
    return;
  }
  shownHandEquipment = equipment;
  untrack(() =>
    cursorUi.setHandAction(
      (equipment && getHandEquipmentDefinition(equipment.itemId)?.definition.handAction) ?? null,
      handPointer,
    ),
  );
});
let shownBodyEquipment = inventory.bodyEquipment.value;
createRenderEffect(() => {
  const equipment = inventory.bodyEquipment.get();
  if (equipment === shownBodyEquipment) {
    return;
  }
  shownBodyEquipment = equipment;
  untrack(followBackpack);
});
function followBackpack(): void {
  const equipped = inventory.getEntity(bodySlotAddress);
  const container = equipped?.components.container;
  const containerId = equipped && container?.type === 'pack' ? backpackContainerId(equipped.id) : undefined;
  if (gameUi.backpackPanel.slotContainer?.id !== containerId) {
    gameUi.backpackPanel.close();
  }
  if (containerId && equipped && container && !gameUi.backpackPanel.slotContainer) {
    gameUi.backpackPanel.open({ containerId, slotCount: container.numslots, prefab: equipped.prefab });
    gameUi.backpackPanel.bindContainer(container.slots, inventorySlotItem);
  }
}

// The inventory bar follows inventory.lua's slots as container panels follow their containers.
gameUi.inventoryBar.bindInventory(inventory, inventorySlotItem);
// Material counts and buffered builds change with transactions and stack consumption.
createRenderEffect(() => {
  inventory.revision.get();
  gameUi.crafting.setMaterialSummary(inventory.materialSummary());
  gameUi.crafting.setBufferedRecipes(inventory.buffered());
});

const applicationBindings = createApplicationBindings({
  gameUi,
  view,
  screenProjection,
  inventory,
  playerEntity: playerInstance,
  locomotor,
  inventorySlotItem,
  actionEvents,
  isActionInterrupting: () => input.isActionInterrupting.get(),
  updateCursor: () => cursorUi.update(),
  turfMap,
  savedBundler: initialSave.players.local.bundler,
});
const sceneResources = await lightingReady
  .then(lighting => {
    window.dispatchEvent(new CustomEvent('game:lighting-ready', { detail: lighting }));
    return startScene(applicationBindings.onContainerInteraction, inventory);
  })
  .catch(error => {
    applicationBindings.dispose();
    throw error;
  });
const { buildingPlacement, worldFx, registry, prefabs, getSaveState, disposalEvents } = sceneResources;
gameUi.crafting.setOwner(playerInstance);
const stopPinControls = bindPinControls(
  gameUi.crafting,
  registerFrontTask,
  () => !input.isBlocked() && !playerGhostMode.value,
);
const stopCraftingTech = playerInstance.ListenForEvent('techtreechange', () => gameUi.crafting.onTechTreeChange());
let stopVignette: (() => void) | undefined;
disposalEvents.on('dispose', () => {
  stopPinControls();
  stopCraftingTech();
  gameUi.crafting.setOwner(undefined);
  gameUi.minimap.dispose();
  stopVignette?.();
});
let wortox: WortoxPlayer | undefined;
try {
  // The scene has registered the item prefabs. Equip restored items as their slots commit.
  loadSavedInventory(inventory, initialSave, INVENTORY_RECIPES);
  gameUi.minimap.bind({
    terrain: turfMap,
    cellSize: TILE_SIZE,
    getPlayerPosition: () => player.position,
    cameraHeading: view.cameraHeading,
  });
  const sanityVignette = await SanityVignette.create(playerSanity.insane, animRoot);
  const stopVignetteUpdate = registerFrontTask(dt => sanityVignette.update(dt));
  stopVignette = () => {
    stopVignetteUpdate();
    sanityVignette.dispose();
  };
  document.body.append(sanityVignette.canvas);
  applicationBindings.bindScene(sceneResources);
  if (playerInstance.wortox) {
    wortox = WortoxPlayer.create({
      world: view,
      body: playerBody,
      physics: playerPhysics,
      fx: worldFx,
      isPassableAtPoint: position =>
        IsPassableAtPoint(playerInstance.TheSim, (x, z) => turfMap.isPassableAtPoint({ x, z }), position.x, position.z),
      saved: initialSave.players.local.wortox,
      resetMinimapOffset: () => gameUi.minimap.setView({ x: player.position.x, z: player.position.z }),
      snapCamera: () => followCamera.snap(),
    });
  }
} catch (error) {
  try {
    sceneResources.dispose();
  } finally {
    applicationBindings.dispose();
  }
  throw error;
}
const onMapActionRequest = (event: GameUiEventMap['game:map-action-request']) => {
  const { position } = event.detail;
  // MapScreen right click: ThePlayer.components.playercontroller:OnMapAction.
  if (playerInstance.components.playercontroller?.OnMapAction(position)) {
    event.preventDefault();
  }
};
gameUi.minimap.addEventListener('game:map-action-request', onMapActionRequest);
disposalEvents.on('dispose', () => {
  gameUi.minimap.removeEventListener('game:map-action-request', onMapActionRequest);
  wortox?.dispose();
});

// health.lua pushes "death" when health reaches 0; SGwilson.lua's death state drops everything and plays the clip.
playerInstance.deathHost = {
  dropEverything: () => {
    inventory.DropEverything();
  },
  // TheWorld.Map:IsPassableAtPoint: neither open ocean nor the void.
  isPassableAtPoint: () =>
    IsPassableAtPoint(
      playerInstance.TheSim,
      (x, z) => turfMap.isPassableAtPoint({ x, z }),
      player.position.x,
      player.position.z,
    ),
};
// player_common.lua OnSetOwner: PlayerActionFilter at the bottom of the stack (ACTION_FILTER_PRIORITIES.default);
// the ghost's filter is pushed above it while dead.
view.mouseActions?.PushActionFilter(PlayerActionFilter, -99);
// The input's picker is the player's playeractionpicker; inst.HUD is the status and map controls.
if (view.mouseActions) {
  playerInstance.components.playeractionpicker = view.mouseActions;
  OnHeavyLiftingDirty(playerInstance);
}
playerInstance.HUD = {
  Show: () => {
    for (const element of [gameUi.statusHud, gameUi.mapControls]) {
      element.style.visibility = '';
    }
  },
  Hide: () => {
    for (const element of [gameUi.statusHud, gameUi.mapControls]) {
      element.style.visibility = 'hidden';
    }
  },
  // inventory:Hide() / Show() while asleep.
  controls: {
    HideCraftingAndInventory: () => {
      gameUi.inventoryBar.style.visibility = 'hidden';
    },
    ShowCraftingAndInventory: () => {
      gameUi.inventoryBar.style.visibility = '';
    },
  },
};
playerInstance.SpawnPrefab = (prefab, position) => registry.SpawnPrefab(prefab, position);
playerInstance.mountFx = display => registry.mountPrefabDisplay(display);
// player_classified's fade and the camera follow the player inst.
const screenFade = createScreenFade();
playerInstance.ScreenFade = (isfadein, time) => screenFade.fade(isfadein, time);
playerInstance.SnapCamera = () => followCamera.snap();
// A saved ghost resumes as a ghost (OnLoad is_ghost → OnMakePlayerGhost({ loading = true })).
if (initialSave.players.local.ghost) {
  playerInstance.PushEvent('makeplayerghost', { loading: true });
}
const stopGhostWatch: (() => void)[] = [];
// A ghost has no inventory: the bar follows the ghost-mode signal, hidden while true and shown again once false.
const watchedGhostMode = watchSignal(playerGhostMode, stop => stopGhostWatch.push(stop));
createEffect(() => {
  gameUi.inventoryBar.style.display = watchedGhostMode.get() ? 'none' : '';
});
// A saved living player at zero health resumes the death flow after inventory and death handlers are bound.
if (playerStats.health.IsDead() && !playerGhostMode.value) {
  playerInstance.PushEvent('death', { cause: playerInstance.deathcause });
}
disposalEvents.on('dispose', () => {
  stopGhostWatch.splice(0).forEach(stop => stop());
  playerInstance.deathHost = undefined;
  playerInstance.SpawnPrefab = undefined;
  playerInstance.mountFx = undefined;
  playerInstance.ScreenFade = undefined;
  playerInstance.SnapCamera = undefined;
  screenFade.dispose();
  delete playerInstance.HUD;
  if (playerInstance.components.playeractionpicker === view.mouseActions) {
    delete playerInstance.components.playeractionpicker;
  }
});

let lastSavedSnapshotId = initialSave.snapshot.id;
let pendingSave = Promise.resolve();
let closeSelection: (() => void) | undefined;
const playerSpawner = new PlayerSpawner(sceneResources.worldEvents, () => {
  if (closeSelection) {
    return;
  }
  input.setBlocked(true);
  SetAutopaused(true);
  closeSelection = openCharacterSelection(prefab => {
    storeReroll(window.sessionStorage, initialSave, getSaveState(), lastSavedSnapshotId, prefab);
    const url = new URL(window.location.href);
    url.search = withMigration(url.search, undefined);
    window.history.replaceState({ ...window.history.state, reroll: true }, '', url);
    window.location.reload();
  });
});
disposalEvents.on('dispose', () => {
  playerSpawner.dispose();
  if (closeSelection) {
    closeSelection();
    SetAutopaused(false);
  }
});
function saveGame(): Promise<void> {
  const save = pendingSave.then(() =>
    gameUi.savingIndicator.whileSaving(async () => {
      const json = serializeSave(initialSave, getSaveState(), SAVE_CATALOG, lastSavedSnapshotId);
      lastSavedSnapshotId = (await downloadClusterSave(json, initialSave.world.prefab)).snapshot.id;
    }),
  );
  pendingSave = save.catch(() => {});
  return save;
}
// Typing a command must not drive the character; closing releases the keyboard again.
gameUi.debugConsole.addEventListener('game:debug-console-toggle', event => {
  input.setBlocked(event.detail.isOpen);
});
/** ThePlayer.Transform:SetPosition: stop walking, move the foot and body together, and snap the camera. */
function teleportPlayerTo(x: number, z: number): void {
  locomotor.stop();
  playerInstance.setPosition(x, 0, z);
  playerPhysics.Teleport();
  playerBody.velocity.set(0, playerBody.velocity.y, 0);
  playerInstance.tileTracker.sync();
  playerInstance.SnapCamera?.();
}

/** c_findnext: the next live instance of the prefab, cycling in insertion order and skipping the player. */
let lastGonext: { prefabId: string; entityId: string } | undefined;
function findNextEntity(prefabId: string): { x: number; z: number } | undefined {
  const matches = [...prefabs.instances(prefabId)].filter(instance => instance !== playerInstance);
  if (!matches.length) {
    return undefined;
  }
  let index = 0;
  if (lastGonext?.prefabId === prefabId) {
    const previous = matches.findIndex(instance => String(instance.entityId) === lastGonext!.entityId);
    if (previous >= 0) {
      index = (previous + 1) % matches.length;
    }
  }
  const instance = matches[index]!;
  lastGonext = { prefabId, entityId: String(instance.entityId) };
  return { x: instance.position.x, z: instance.position.z };
}

gameUi.debugConsole.addEventListener('game:debug-command', event => {
  const { command } = event.detail;
  void executeDebugCommand(
    command,
    inventory,
    prefabId => registry.spawn(prefabId),
    saveGame,
    setPlayerSanityPercent,
    async () => {
      await SendLightningStrike({ root: scene, fx: worldFx, sim: prefabs }, player.position);
    },
    teleportPlayerTo,
    findNextEntity,
    worldState.nightmareclock,
  )
    .then(result => {
      if (result.ok) {
        console.info(result.message);
      } else {
        console.warn(result.message);
      }
    })
    .catch((error: unknown) => {
      console.error(`Unable to execute debug command: ${command}`, error);
    });
});

window.addEventListener('game:slot-transfer-request', event => {
  const detail = event.detail;
  if (!Number.isSafeInteger(detail.amount) || detail.amount <= 0) {
    return;
  }

  const transferred = detail.swapWith
    ? inventory.swap(detail.from, detail.to, {
        from: { entityId: detail.entityId, itemId: detail.itemId, skinId: detail.skinId, count: detail.amount },
        to: detail.swapWith,
      })
    : inventory.transfer(detail.from, detail.to, detail.amount, {
        itemId: detail.itemId,
        entityId: detail.entityId,
        skinId: detail.skinId,
      });
  slotTransferController.completeTransfer(detail.operationId, transferred);
});
window.addEventListener('game:cursor-return-request', event => {
  const { origin } = event.detail;
  inventory.returnCursor(origin);
});
window.addEventListener('game:slot-select', () => {
  if (!inventory.GetActiveItem()) {
    actionEvents.emit('action:interrupt', { reason: 'slot-select' });
  }
});
gameUi.crafting.addEventListener('game:craft-request', event => {
  // widgetutil.lua 60-62. Held clicks must not interrupt the build in progress.
  if (playerInstance.hasTag('busy') || playerInstance.sg.hasStateTag('busy')) {
    return;
  }
  actionEvents.emit('action:interrupt', { reason: 'craft' });
  const { recipeId, skinId } = event.detail;
  const recipe = INVENTORY_RECIPES[recipeId];
  const builder = playerInstance.components.builder;
  if (!recipe || (recipe.builderTag && !builder?.CanLearn(recipe))) {
    return;
  }

  const make = () =>
    inventory.craft(recipe, skinId, inventoryReceiveEffect(gameUi, screenProjection.GetScreenPos(player.position)));
  // Free-build prototyping: MakeRecipe's success action, or BufferBuild once the build is paid.
  const prototype = () =>
    builder?.TryActivateCurrentResearchMachineOnFreeBuild({
      name: recipeId,
      tech: recipe.tech,
    });
  if (!recipe.buffered) {
    // builder:MakeRecipe: dolongaction makes the product. Deployable items go into inventory.
    playBuild(playerInstance, () => {
      const built = make();
      if (built) {
        prototype();
      }
      return built;
    });
    return;
  }
  // builder:BufferBuild buffers a placer's build at once; the placer's BUILD makes it.
  let buffered = inventory.isBuffered(recipeId);
  if (!buffered && make()) {
    buffered = true;
    prototype();
  }
  if (buffered && isManagedBuildingId(recipeId)) {
    void buildingPlacement.begin(recipeId, inventory.bufferedSkin(recipeId)).catch((error: unknown) => {
      console.error(`Unable to start ${recipeId} placement`, error);
    });
  }
});

/** All startup resources and bindings are ready, and the complete scene has rendered. */
export const gameReady = gameUi.minimap
  .prepareTerrain()
  .then(() => sceneResources.start())
  .then(() => {
    if (isReroll && hasPlayerInventory(playerInstance)) {
      OnNewSpawn(playerInstance);
      playerSpawner.SpawnAtLocation(
        sceneResources.worldEvents,
        playerInstance,
        ...initialSave.players.local.transform.position,
        false,
      );
    }
    OnPlayerJoined(playerInstance);
    if (isReroll) {
      finishReroll(window.sessionStorage);
      const state = { ...window.history.state };
      delete state.reroll;
      window.history.replaceState(state, '');
    }
    renderer.domElement.dataset.loaded = 'true';
    input.setBlocked(false);
  })
  .catch(error => {
    sceneResources.dispose();
    throw error;
  });
await gameReady;
