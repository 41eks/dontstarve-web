import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Inspectable } from '../../componets/src/inspectable';
import { WaterProofer } from '../../componets/src/waterproofer';
import { Soul } from '../../componets/src/soul';
import type { EntityTask } from './prefabInstance';
import { addComponent } from './components';
import { RemovePhysicsColliders } from './standardcomponents';
import { groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { animationTiming, animationLengths } from './animationTimings';
import { DoHeal } from './wortox_soul_common';
import { TheSim } from './TheSim';

class WortoxSoul extends ItemEntity {
  _task?: EntityTask;
}
registerItemEntityClass('wortox_soul', (...args) => new WortoxSoul(...args));
const lengths = animationLengths('wortox_soul_ball.zip');
// wortox_soul.lua 18-24
function topocket(inst: WortoxSoul) {
  inst.persists = true;
  if (inst._task) {
    inst._task.Cancel();
    inst._task = undefined;
  }
}
// Lua 35-52
function KillSoul_FromPocket(inst: WortoxSoul) {
  // Not ported (Lua 36-45): Soul Protector. if inst.soul_doburst then ... end
  inst.AnimState.PlayAnimation('idle_pst');
  inst.ListenForEvent('animover', soul => soul.remove());
  inst.SoundEmitter!.PlaySound('dontstarve/characters/wortox/soul/spawn', undefined, 0.5);
  DoHeal(inst);
}
// Lua 54-62
function toground(inst: WortoxSoul) {
  inst.persists = false;
  inst._task ??= inst.DoTaskInTime(1, KillSoul_FromPocket);
  if (inst.AnimState.IsCurrentAnimation('idle_loop')) {
    const { frames } = animationTiming('wortox_soul_ball.zip', 'idle_loop');
    inst.sprite.setFrameAt(Math.floor(Math.random() * frames) / frames);
  }
}
// Lua 76-89
const SOUL_TAGS = ['soul'];
function OnDropped(inst: ItemEntity) {
  const stack = inst.components.stackable;
  if (stack.IsStack()) {
    const { x, y, z } = inst.position;
    const num =
      10 - TheSim.FindEntities(inst.position.x, inst.position.y, inst.position.z, dstUnitsToWorld(4), SOUL_TAGS).length;
    if (num > 0) {
      const count = Math.min(num, stack.StackSize());
      for (let i = 0; i < count; i++) {
        const soul = stack.Get();
        soul.setPosition(x, y, z);
        soul.components.inventoryitem.OnDropped(true);
      }
    }
  }
}
// Lua 264-330
export function wortoxSoulPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return groundItemPrefab('wortox_soul', world, {
    configure(inst) {
      if (!(inst instanceof WortoxSoul)) {
        throw new Error('Expected wortox_soul');
      }
      inst.AddSoundEmitter();
      RemovePhysicsColliders(inst);
      const playback = new AnimPlayback(lengths, event => inst.PushEvent(event));
      inst.AnimState.BindPlayback(playback);
      inst.onRemove(() => playback.dispose());
      inst.AnimState.PlayAnimation('idle_loop', true);
      inst.AnimState.SetScale(0.8, 0.8);
      for (const tag of [
        'nosteal',
        'sloweat',
        'NOCLICK',
        'soul',
        'rechargeable',
        'rechargeable_bonus',
        'waterproofer',
      ]) {
        inst.addTag(tag);
      }
      inst.components.inventoryitem.canbepickedup = false;
      // Not ported (Lua 306, 311-315): pocket restrictions and hop recharge meter.
      // inst.components.inventoryitem.canonlygoinpocketorpocketcontainers = true
      // inst.components.stackable.forcedropsingle = true
      // inst:AddComponent("rechargeable")
      inst.components.inventoryitem.SetOnDroppedFn(OnDropped);
      addComponent(inst, 'inspectable', Inspectable);
      addComponent(inst, 'soul', Soul);
      addComponent(inst, 'waterproofer', WaterProofer).SetEffectiveness(0);
      inst.ListenForEvent('onputininventory', topocket);
      inst.ListenForEvent('ondropped', toground);
      toground(inst);
      // Not ported (Lua 328-329): skill modifiers. inst.ModifyStats = ModifyStats
    },
  });
}
