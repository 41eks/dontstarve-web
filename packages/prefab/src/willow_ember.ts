import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { AOESpell, type AOESpellResult } from '../../componets/src/aoespell';
import { AOETargeting } from '../../componets/src/aoetargeting';
import type { ChannelCaster } from '../../componets/src/channelcaster';
import { Fuel } from '../../componets/src/fuel';
import { Inspectable } from '../../componets/src/inspectable';
import { TOTAL_DAY_TIME } from '../../componets/src/perishable';
import { SpellBook, type SpellBookItem } from '../../componets/src/spellbook';
import type { SpellBookCooldowns } from '../../componets/src/spellbookcooldowns';
import { animationFrameRates, animationLengths } from './animationTimings';
import { addComponent } from './components';
import { FLAMETHROWER_FX_ID, type FlamethrowerFxInstance } from './flamethrower_fx';
import { groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import type { EntityTask, PrefabInstance } from './prefabInstance';
import { SpawnPrefab } from './SpawnPrefab';
import { RemovePhysicsColliders } from './standardcomponents';
import { TheSim } from './TheSim';

/**
 * prefabs/willow_ember.lua: Willow's embers and the lunar flame cast with them. Not ported: her other spells and the
 * shadow flame, the spell wheel with its art, sounds and reticules, the skill tree's refresh events and the fire frenzy
 * buff.
 */
export const WILLOW_EMBER_ID = 'willow_ember' as const;

const ARCHIVE = 'willow_embers.zip';
const SCALE = 0.8;
// TUNING.WILLOW_EMBER_*, WILLOW_LUNAR_FIRE_* and HUGE_FUEL.
const WILLOW_EMBER_DURATION = TOTAL_DAY_TIME;
const WILLOW_EMBER_LUNARFIRE = 5;
const WILLOW_LUNAR_FIRE_TIME = 5;
const WILLOW_LUNAR_FIRE_COOLDOWN = 13;
const HUGE_FUEL = 30 * 9;
/** STRINGS.PYROMANCY.LUNAR_FIRE */
const LUNAR_FIRE = '月焰（5余烬）';

/** Who casts with embers: a player with these components, which player_common.ts does not add yet. */
export type EmberCaster = PrefabInstance & {
  readonly components: {
    readonly channelcaster?: ChannelCaster;
    readonly spellbookcooldowns?: SpellBookCooldowns;
    readonly inventory?: {
      Has(prefab: string, amount?: number): boolean;
      ConsumeByName(prefab: string, amount?: number): void;
    };
  };
};

/** The holder `onputininventory` names: a player, whose skills give the spells, or a holder without any. */
type EmberOwner = { readonly components?: { readonly skilltreeupdater?: { IsActivated(skill: string): boolean } } };

export class WillowEmberInstance extends ItemEntity {
  declare readonly components: ItemEntity['components'] & {
    spellbook: SpellBook<WillowEmberInstance>;
    aoetargeting: AOETargeting;
    aoespell: AOESpell<WillowEmberInstance, EmberCaster>;
  };
  _task?: EntityTask;
  /** Whose skills its spells are. */
  _owner?: EmberOwner;
}
registerItemEntityClass(WILLOW_EMBER_ID, (...args) => new WillowEmberInstance(...args));

// Lua 64-69
function KillEmber(inst: WillowEmberInstance): void {
  inst.ListenForEvent('animover', () => inst.remove());

  inst.AnimState.PlayAnimation('idle_pst');
  inst.SoundEmitter!.PlaySound('dontstarve/characters/wortox/soul/spawn', undefined, 0.5);
}

// Lua 71-86
function toground(inst: WillowEmberInstance): void {
  inst.persists = false;

  inst._task ??= inst.DoTaskInTime(WILLOW_EMBER_DURATION, () => KillEmber(inst));

  if (inst.AnimState.IsCurrentAnimation('idle_loop')) {
    inst.AnimState.SetFrame(Math.floor(Math.random() * inst.AnimState.GetCurrentAnimationNumFrames()));
  }

  inst._owner = undefined;
}

// Lua 88
const EMBER_TAGS = ['willow_ember'];

// Lua 90-104
function OnDropped(inst: ItemEntity): void {
  const { stackable } = inst.components;
  if (stackable.IsStack()) {
    const { x, y, z } = inst.position;
    const num = 10 - TheSim.FindEntities(x, y, z, dstUnitsToWorld(4), EMBER_TAGS).length;

    if (num > 0) {
      const count = Math.min(num, stackable.StackSize());
      for (let i = 0; i < count; i++) {
        const ember = stackable.Get();
        ember.setPosition(x, y, z);
        ember.components.inventoryitem.OnDropped(true);
      }
    }
  }
}

// Lua 109-111, for the lunar flame's cost.
function CheckStackSize(inst: WillowEmberInstance, doer: EmberCaster): boolean {
  return doer.components.inventory?.Has(inst.prefab, WILLOW_EMBER_LUNARFIRE) ?? false;
}

/**
 * Lua 144-197: the slots in order, then the active item. Not ported: a used up stack taking the place of the next one,
 * which lets a player go on casting with the same ember.
 */
function ConsumeEmbers(inst: WillowEmberInstance, doer: EmberCaster, amount: number): void {
  doer.components.inventory!.ConsumeByName(inst.prefab, amount);
}

// Lua 325-329
function EndLunarFire(doer: EmberCaster): void {
  doer.components.channelcaster?.StopChanneling();
}

// Lua 331-364
function TryLunarFire(inst: WillowEmberInstance, doer: EmberCaster): boolean {
  const { channelcaster } = doer.components;
  if (CheckStackSize(inst, doer) && channelcaster !== undefined && !channelcaster.IsChanneling()) {
    const fx = SpawnPrefab(FLAMETHROWER_FX_ID, doer.getPosition()) as FlamethrowerFxInstance;
    fx.entityParent = doer;
    fx.SetFlamethrowerAttacker(doer);

    const endtask = fx.DoTaskInTime(WILLOW_LUNAR_FIRE_TIME, () => EndLunarFire(doer));

    let burning = true;
    fx.ListenForEvent(
      'stopchannelcast',
      () => {
        if (burning) {
          endtask.Cancel();
          fx.KillFX();
          burning = false;
        }
      },
      doer,
    );

    doer.components.spellbookcooldowns?.RestartSpellCooldown('lunar_fire', WILLOW_LUNAR_FIRE_COOLDOWN);

    if (channelcaster.StartChanneling()) {
      return true;
    }

    // channelcast fail
    fx.remove();
  }
  return false;
}

// Lua 430-443. Not ported (Lua 433-434): CANT_SPELL_MOUNTED; no rider is ported.
function LunarFireSpellFn(inst: WillowEmberInstance, doer: EmberCaster): AOESpellResult {
  if (doer.components.spellbookcooldowns?.IsInCooldown('lunar_fire')) {
    return [false, 'SPELL_ON_COOLDOWN'];
  } else if (!CheckStackSize(inst, doer)) {
    return [false, 'NOT_ENOUGH_EMBERS'];
  } else if (TryLunarFire(inst, doer)) {
    ConsumeEmbers(inst, doer, WILLOW_EMBER_LUNARFIRE);
    return [true];
  }
  return [false];
}

// Lua 627-860: the spells by the skill that gives them, in SKILLTREE_SPELL_ORDER.
const SKILLTREE_SPELL_DEFS: readonly (readonly [skill: string, spell: SpellBookItem<WillowEmberInstance>])[] = [
  [
    'willow_allegiance_lunar_fire',
    {
      label: LUNAR_FIRE,
      onselect(inst) {
        inst.components.spellbook.SetSpellName(LUNAR_FIRE);
        inst.components.aoetargeting.SetDeployRadius(0);
        inst.components.aoespell.SetSpellFn(LunarFireSpellFn);
      },
    },
  ],
];

// Lua 862-873
function updatespells(inst: WillowEmberInstance, owner: EmberOwner | undefined): void {
  const skills = owner?.components?.skilltreeupdater;
  inst.components.spellbook.SetItems(
    SKILLTREE_SPELL_DEFS.filter(([skill]) => skills?.IsActivated(skill)).map(([, spell]) => spell),
  );
}

// Lua 903-915
function topocket(inst: WillowEmberInstance, owner: EmberOwner | undefined): void {
  inst.persists = true;
  inst._task?.Cancel();
  inst._task = undefined;

  if (owner !== inst._owner) {
    updatespells(inst, owner);
    inst._owner = owner;
  }
}

/** Lua 920-1017. SetBank, SetBuild and stackable.maxsize are the item's data. */
export function willowEmberPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return groundItemPrefab(WILLOW_EMBER_ID, world, {
    configure(inst) {
      if (!(inst instanceof WillowEmberInstance)) {
        throw new Error('Expected willow_ember');
      }
      inst.AddSoundEmitter();
      RemovePhysicsColliders(inst);

      const playback = new AnimPlayback(
        animationLengths(ARCHIVE),
        name => inst.PushEvent(name),
        animationFrameRates(ARCHIVE),
      );
      inst.AnimState.BindPlayback(playback);
      inst.onRemove(() => playback.dispose());
      inst.AnimState.PlayAnimation('idle_loop', true);
      inst.AnimState.SetScale(SCALE, SCALE);

      inst.addTag('nosteal');
      inst.addTag('NOCLICK');
      inst.addTag('willow_ember');

      addComponent(inst, 'spellbook', SpellBook<WillowEmberInstance>);
      inst.components.spellbook.SetRequiredTag('ember_master');
      inst.components.spellbook.SetItems([]);

      addComponent(inst, 'aoetargeting', AOETargeting);
      inst.components.aoetargeting.SetAllowWater(true);

      const fuel = addComponent(inst, 'fuel', Fuel);
      fuel.fueltype = 'LIGHTER';
      fuel.fuelvalue = HUGE_FUEL;

      addComponent(inst, 'aoespell', AOESpell<WillowEmberInstance, EmberCaster>);

      inst.components.inventoryitem.canbepickedup = false;
      // Not ported (Lua 988): inst.components.inventoryitem.canonlygoinpocket = true
      inst.components.inventoryitem.SetOnDroppedFn(OnDropped);

      addComponent(inst, 'inspectable', Inspectable);

      inst.ListenForEvent('onputininventory', (_inst, owner) => topocket(inst, owner as EmberOwner | undefined));
      inst.ListenForEvent('ondropped', () => toground(inst));

      toground(inst);
    },
  });
}
