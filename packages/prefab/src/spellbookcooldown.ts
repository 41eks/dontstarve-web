import { SpriteState } from '@dontstarve-web/display';
import type { SpellBookCooldown } from '../../componets/src/spellbookcooldowns';
import { UpdateLooper } from '../../componets/src/updatelooper';
import { addComponent } from './components';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';

/** prefabs/spellbookcooldown.lua: a spell's cooldown, a child of its caster. */
export const SPELLBOOKCOOLDOWN_ID = 'spellbookcooldown' as const;

export class SpellbookcooldownInstance extends PrefabInstance implements SpellBookCooldown {
  declare readonly components: PrefabInstance['components'] & { updatelooper: UpdateLooper };
  /** What is left of the cooldown, from 1 to 0. */
  pct = 1;
  _name = '';
  /** Tenths of a second. */
  _len = 0;
  GetSpellName!: () => string;
  GetLength!: () => number;
  GetPercent!: () => number;
  InitSpellCooldown!: (spellname: string, duration: number) => void;
  RestartSpellCooldown!: (duration: number) => void;
}

// Lua 7-9
function GetSpellName(inst: SpellbookcooldownInstance): string {
  return inst._name;
}

// Lua 11-13
function GetLength(inst: SpellbookcooldownInstance): number {
  return inst._len / 10;
}

// Lua 15-17
function GetPercent(inst: SpellbookcooldownInstance): number {
  return inst.pct;
}

// Lua 21-48. Not ported: _pct, syncdelay and `overtime`, which send the percent to clients.
function SetPercent(inst: SpellbookcooldownInstance, percent: number): void {
  if (percent <= 0) {
    inst.remove();
  } else if (percent >= 1) {
    inst.pct = 1;
  } else {
    inst.pct = percent;
  }
}

// Lua 54-65
function OnWallUpdate(inst: SpellbookcooldownInstance, dt: number): void {
  if (inst.pct > 0) {
    if (inst._len <= 0) {
      SetPercent(inst, 0);
    } else {
      SetPercent(inst, Math.max(0, inst.pct - dt / (inst._len / 10)));
    }
  }
}

/** The duration as the Lua's net_ushortint of tenths of a second holds it. */
const toLength = (duration: number): number => Math.min(Math.max(Math.floor(duration * 10 + 0.5), 0), 65535);

// Lua 67-70
function InitSpellCooldown(inst: SpellbookcooldownInstance, spellname: string, duration: number): void {
  inst._name = spellname;
  inst._len = toLength(duration);
}

// Lua 72-75
function RestartSpellCooldown(inst: SpellbookcooldownInstance, duration: number): void {
  inst._len = toLength(duration);
  SetPercent(inst, 1);
}

// Lua 77-128. Not ported: the client's namedirty and pctdirty, and LongUpdate, which nothing calls.
function fn(): SpellbookcooldownInstance {
  const inst = new SpellbookcooldownInstance(SPELLBOOKCOOLDOWN_ID, new SpriteState({ name: '', none: true }));
  // Lua 84
  inst.Hide();
  // Lua 85
  inst.addTag('CLASSIFIED');

  // Lua 99-101
  inst.GetSpellName = () => GetSpellName(inst);
  inst.GetLength = () => GetLength(inst);
  inst.GetPercent = () => GetPercent(inst);

  // Lua 103-104
  addComponent(inst, 'updatelooper', UpdateLooper);
  inst.components.updatelooper.AddOnWallUpdateFn(OnWallUpdate);

  // Lua 118-119
  inst.InitSpellCooldown = (spellname, duration) => InitSpellCooldown(inst, spellname, duration);
  inst.RestartSpellCooldown = duration => RestartSpellCooldown(inst, duration);

  // Lua 122
  inst.persists = false;

  return inst;
}

export function spellbookcooldownPrefabs(): Record<
  typeof SPELLBOOKCOOLDOWN_ID,
  PrefabEntityDefinition<SpellbookcooldownInstance>
> {
  return { [SPELLBOOKCOOLDOWN_ID]: { fn, targetable: false } };
}

/** Only spellbookcooldowns.ts spawns it, and no save holds it. */
export const spellbookcooldownRegistration = {
  create: spellbookcooldownPrefabs,
  families: { spellbookcooldowns: definePrefabIds([]) },
};
