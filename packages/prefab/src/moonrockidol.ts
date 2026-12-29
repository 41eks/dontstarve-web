import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { MoonRelic } from '../../componets/src/moonrelic';
import { Inspectable } from '../../componets/src/inspectable';
import type { InventoryActor } from '../../componets/src/inventoryitem';
import type { EntityTask } from './prefabInstance';
import { animationTiming } from './animationTimings';
import { addComponent } from './components';
import { groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunch } from './standardcomponents';
import { TheSim } from './TheSim';

class MoonrockidolInstance extends ItemEntity {
  _task?: EntityTask;
}
registerItemEntityClass('moonrockidol', (...args) => new MoonrockidolInstance(...args));

// moonrockidol.lua 7-16
function turnon(inst: MoonrockidolInstance, instant?: boolean): void {
  if (instant) {
    inst.AnimState.PlayAnimation('idol_loop', true);
    const { frames } = animationTiming('moonrock_idol.zip', 'idol_loop');
    inst.sprite.setFrameAt(Math.floor(Math.random() * frames) / frames);
  } else {
    inst.AnimState.PlayAnimation('idol_pre');
    inst.AnimState.PushAnimation('idol_loop', true);
  }
  inst.sprite.setLightOverride(0.2);
}
// Lua 18-21
function turnoff(inst: MoonrockidolInstance): void {
  inst.AnimState.PlayAnimation('idle');
  inst.sprite.setLightOverride(0);
}
// Lua 23-33
function topocket(inst: MoonrockidolInstance): void {
  if (inst._task) {
    turnoff(inst);
  }
}
function toground(inst: MoonrockidolInstance): void {
  if (inst._task) {
    turnon(inst);
  }
}
// Lua 35-41
function onproximitytimeout(inst: MoonrockidolInstance): void {
  inst._task = undefined;
  inst.components.inventoryitem.ChangeImageName('moonrockidol.tex', 'images/inventoryimages.xml');
  if (!inst.components.inventoryitem.IsHeld()) {
    turnoff(inst);
  }
}
// Lua 43-53
function onmoonportalproximity(inst: MoonrockidolInstance, data?: { instant?: boolean }): void {
  if (inst._task) {
    inst._task.Cancel();
  } else {
    inst.components.inventoryitem.ChangeImageName('moonrockidolon.tex', 'images/inventoryimages.xml');
    if (!inst.components.inventoryitem.IsHeld()) {
      turnon(inst, data?.instant);
    }
  }
  inst._task = inst.DoTaskInTime(1.05, onproximitytimeout);
}
// Lua 55-61
const MOONPORTAL_TAGS = ['moonportal'];
function onbuilt(inst: ItemEntity, builder: InventoryActor): void {
  if (
    inst instanceof MoonrockidolInstance &&
    TheSim.FindEntities(...builder.getPosition().toArray(), dstUnitsToWorld(8), MOONPORTAL_TAGS).length
  ) {
    onmoonportalproximity(inst, { instant: true });
  }
}
// Lua 63-101. groundItemPrefab sets the bank/build, inventory physics and sinks flag.
export function moonrockidolPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return groundItemPrefab('moonrockidol', world, {
    configure(inst) {
      if (!(inst instanceof MoonrockidolInstance)) {
        throw new Error('Expected moonrockidol');
      }
      inst.addTag('moonportalkey');
      inst.addTag('donotautopick');
      addComponent(inst, 'inspectable', Inspectable);
      addComponent(inst, 'moonrelic', MoonRelic);
      MakeHauntableLaunch(inst);
      inst.ListenForEvent('onputininventory', topocket);
      inst.ListenForEvent('ondropped', toground);
      inst.ListenForEvent('ms_moonportalproximity', onmoonportalproximity);
      inst.OnBuiltFn = onbuilt;
    },
  });
}
