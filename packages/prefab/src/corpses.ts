import { SpriteState } from '@dontstarve-web/display';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { GetCombatFxSize } from '../../componets/src/componentutil';
import { EntityTracker } from '../../componets/src/entitytracker';
import type { EventData } from '../../componets/src/entityEvents';
import type { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import type { Propagator } from '../../componets/src/propagator';
import { SanityAura } from '../../componets/src/sanityaura';
import { SavedScale } from '../../componets/src/savedscale';
import { SourceModifierList } from '../../componets/src/sourcemodifierlist';
import { Timer } from '../../componets/src/timer';
import { HoundStateGraph } from '../../stategraphs/src/SGhound';
import { addComponent, removeComponent } from './components';
import { HOUNDCORPSE_CONFIG as CONFIG } from './generated/houndcorpse.schema';
import type * as Lua from './generated/houndcorpse.schema';
import type { HoundInstance } from './hound';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { EntityPersistData } from './saveRecord';
import { ErodeAway } from './simutil';
import { ReplacePrefab } from './SpawnPrefab';
import {
  DefaultBurntCorpseFn,
  DefaultExtinguishCorpseFn,
  MakeHauntableIgnite,
  MakeInventoryPhysics,
  MakeMediumBurnableCorpse,
} from './standardcomponents';

/**
 * prefabs/corpses.lua MakeCreatureCorpse for one row of corpses_defs.lua, houndcorpse (Lua 327-360 there). The other
 * creatures' corpses are not ported, nor what only they use:
 * - the lunar rift mutation: UpdateFlash, StartLunarRiftMutation, StartGestaltTimer, ImmediateGestaltMutate,
 *   TryGestaltMutateTaskOnSleep, SpawnGestalt and SetGestaltCorpse (Lua 220-267, 286-292, 302-340, 371-377);
 * - the other rows' physics, faces, scale, override build, tags, OnSave, OnLoad and postinits;
 * - MakeCreatureCorpse_Prop (Lua 819-893), and OnElectrocute (Lua 517-528), which nothing registers.
 */
export const HOUNDCORPSE_ID = CONFIG.prefab;

// Lua 14-20
const CORPSE_TIMERS = {
  ERODE: 'erode_timer',
  REVIVE_MUTATE: 'revive_timer', // A non gestalt mutation. e.g. Horror Hound
} as const;
const PERSIST_FADE_TIMER_SOURCE = 'persist_fade_timer_source';
// Lua 21
const GESTALT_TRACK_NAME = 'gestalt';

/** OnSave's record, beside the components'. */
export type CorpseSaveData = EntityPersistData;

/** corpses.lua MakeCreatureCorpse's inst, for the hound. */
export class HoundCorpseInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable?: Inspectable;
    sanityaura: SanityAura;
    lootdropper: LootDropper;
    entitytracker: EntityTracker<PrefabInstance>;
    savedscale: SavedScale;
    /** Gone once it erodes, mutates or came from a creature without one. */
    burnable?: Burnable;
    propagator?: Propagator;
    timer: Timer;
    hauntable: Hauntable;
  };
  declare sg: HoundInstance['sg'];
  declare SoundEmitter: HoundInstance['SoundEmitter'];
  /** The logical clip clock whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  creature!: string;
  nameoverride?: string;
  displaynameoverride?: string;
  displaynamefn!: Lua.DisplayNameFn;
  is_corpse?: true;
  mutantprefab?: string;
  spawn_lunar_mutated_tuning?: string;
  meat_level!: number;
  meat!: number;
  /** What the creature would have dropped. */
  corpse_loot?: string[];
  no_destroy_on_burn?: boolean;
  noburn?: boolean;
  /** Set while a buzzard, not ported, puts the corpse out. */
  _skip_extinguish_fade?: boolean;
  persist_sources!: SourceModifierList;
  check_persist_task?: EntityTask;
  mutate_task?: EntityTask;
  erode_task?: EntityTask;

  StartLunarMutation!: (loading?: boolean) => void;
  WillMutate!: () => boolean;
  IsMutating!: () => boolean;
  IsFading!: () => boolean;
  HasGestaltArriving!: () => boolean;
  GetMutantPrefab!: () => string | undefined;
  SetAltBuild!: (build: string) => void;
  SetAltBank!: (bank: string) => void;
  StartFadeTimer!: (time: number) => void;
  StartReviveMutateTimer!: (time: number) => void;
  SetNonGestaltCorpse!: () => void;
  DropCorpseLoot!: () => void;
  SetMeatPercent!: (pct: number) => void;
  GetMeatPercent!: () => number;
  SetMeat!: (meat: number) => void;
  GetMaxMeat!: () => number;
  GetMeatPerLevel!: () => number;
  SetPersistSource!: (source: string, persists: boolean) => void;
  RemovePersistSource!: (source: string) => void;
}

// Lua 25-27
const HasGestaltArriving: Lua.HasGestaltArriving = inst =>
  inst.components.entitytracker.GetEntity(GESTALT_TRACK_NAME) !== undefined;

// Lua 29-36. Not ported (Lua 30-33): gestalt:SetTarget(nil); no gestalt comes for a hound's corpse.
const OnIgnited: Lua.OnIgnited = inst => {
  inst.components.timer.StopTimer(CORPSE_TIMERS.REVIVE_MUTATE);
};

// Lua 38-43
const OnBurnt: Lua.OnBurnt = inst => {
  if (!inst.no_destroy_on_burn) {
    DefaultBurntCorpseFn(inst);
    inst.DropCorpseLoot();
  }
};

// Lua 45-52
const OnExtinguish: Lua.OnExtinguish = inst => {
  // _skip_extinguish_fade is a hack to let buzzards extinguish the corpse without it being lost
  // no_destroy_on_burn is for Willow corpses!
  if (!inst.IsMutating() && !inst._skip_extinguish_fade && !inst.no_destroy_on_burn) {
    DefaultExtinguishCorpseFn(inst);
    inst.DropCorpseLoot();
  }
};

// Lua 54-58
const GetStatus: Lua.GetStatus = inst =>
  inst.IsMutating()
    ? 'REVIVING'
    : inst.components.burnable !== undefined && inst.components.burnable.IsBurning()
      ? 'BURNING'
      : undefined;

// Lua 60-63: the key of STRINGS.NAMES. Not ported (Lua 61): BUILDS_TO_NAMES has no row for the hound.
const DisplayNameFn: Lua.DisplayNameFn = inst =>
  (inst.displaynameoverride ?? inst.nameoverride ?? inst.creature).toUpperCase();

// Lua 65-67
const GetMutantPrefab: Lua.GetMutantPrefab = inst => inst.mutantprefab;

// This is no longer needed for corpses spawned from dying mobs as we copy build and bank already and keep it saved.
// Lua 78-80
const SetAltBuild: Lua.SetAltBuild = (inst, build) => {
  inst.AnimState.SetBuild(`${build}.zip`);
};

// Lua 82-84
const SetAltBank: Lua.SetAltBank = (inst, bank) => {
  inst.AnimState.SetBank(bank);
};

// Lua 86-103. Not ported: is_gestalt_mutating (Lua 88), and corpsedata (Lua 99), which no creature here gives one.
// inst.build and inst.bank (Lua 89-90) are never set.
const OnSave: Lua.OnSave = (inst, data) => {
  if (inst.sg.hasStateTag('prerift_mutating')) {
    data.is_reviving = true;
  }
  if (inst.meat < inst.GetMaxMeat()) {
    data.meat = Math.floor(inst.meat * 10 + 0.5) * 0.1;
  }

  data.build_hash = inst.AnimState.GetBuild();
  data.bank_hash = inst.AnimState.GetBankHash();

  if (inst.corpse_loot !== undefined) {
    data.corpse_loot = [...inst.corpse_loot];
  }

  // Extra data from the creature
  if (inst.sg.mem.nolunarmutate) {
    data.nolunarmutate = true;
  }
  if (inst.no_destroy_on_burn) {
    data.no_destroy_on_burn = true;
  }
  if (inst.noburn) {
    data.noburn = true;
  }
};

// Lua 105-145. Not ported: corpsedata (Lua 107), and ready and is_gestalt_mutating (Lua 139-140), the rift mutation's.
const OnLoad: Lua.OnLoad = (inst, data) => {
  if (data !== undefined) {
    //-- DEPRECATED -----
    if (data.build) {
      SetAltBuild(inst, data.build);
    }
    if (data.bank) {
      SetAltBank(inst, data.bank);
    }
    //-------------------
    if (data.build_hash) {
      inst.AnimState.SetBuild(`${data.build_hash}.zip`);
    }
    if (data.bank_hash) {
      inst.AnimState.SetBank(data.bank_hash);
    }
    if (data.meat !== undefined) {
      inst.SetMeat(Math.max(0, Math.min(data.meat, inst.GetMaxMeat())));
    }
    if (data.nolunarmutate) {
      inst.sg.mem.nolunarmutate = true;
    }
    if (data.no_destroy_on_burn) {
      inst.no_destroy_on_burn = data.no_destroy_on_burn;
    }
    if (data.noburn) {
      removeComponent(inst, 'burnable');
      inst.noburn = true;
    }
    if (data.corpse_loot !== undefined) {
      inst.corpse_loot = [...data.corpse_loot];
    }
    if (data.is_reviving) {
      inst.StartLunarMutation(true);
    }
  }
};

// Lua 147-155. Not ported (Lua 148-150): the hound's onloadpostpass, warg:RememberFollowerCorpse(inst); only a
// mutatedwarg, which is not ported, is kept as the corpse's "warg".
const OnLoadPostPass: Lua.OnLoadPostPass = inst => {
  if (inst.components.timer.TimerExists(CORPSE_TIMERS.ERODE)) {
    inst.SetPersistSource(PERSIST_FADE_TIMER_SOURCE, true);
  }
};

// Lua 158-173. Not ported (Lua 168-169): corpseerodefn and corpsedeathtime, which the hound's row does not set.
const DoErode: Lua.DoErode = inst => {
  if (inst.components.burnable !== undefined) {
    inst.components.burnable.fastextinguish = true;
    removeComponent(inst, 'burnable');
  }
  inst.addTag('NOCLICK');
  inst.DropCorpseLoot();
  inst.removeTag('creaturecorpse');
  inst.persists = false;

  inst.erode_task = inst.DoTaskInTime(1, ErodeAway);
};

const NUM_MEAT_LEVELS = CONFIG.meatLevels; // NOTE: level 4 is "empty"

// Lua 178-185
const SetMeatLevel: Lua.SetMeatLevel = (inst, level) => {
  if (inst.meat_level !== level) {
    if (level > NUM_MEAT_LEVELS) {
      DoErode(inst);
    }
    inst.meat_level = level;
  }
};

// Lua 187-190
const GetMeatPerLevel: Lua.GetMeatPerLevel = inst => {
  const [, sz] = GetCombatFxSize(inst);
  return CONFIG.tuning.CREATURE_CARCASS_MEAT_PER_LEVEL[sz];
};

// Lua 192-194
const GetMaxMeat: Lua.GetMaxMeat = inst => GetMeatPerLevel(inst) * NUM_MEAT_LEVELS;

// Lua 196-201
const SetMeat: Lua.SetMeat = (inst, meat) => {
  if (inst.meat !== meat) {
    inst.meat = meat;
    SetMeatLevel(inst, NUM_MEAT_LEVELS + 1 - Math.ceil(meat / GetMeatPerLevel(inst)));
  }
};

// Lua 203-206
const SetMeatPercent: Lua.SetMeatPercent = (inst, pct) => {
  const maxmeat = GetMaxMeat(inst);
  SetMeat(inst, Math.max(0, Math.min(pct * maxmeat, maxmeat)));
};

// Lua 208-210
const GetMeatPercent: Lua.GetMeatPercent = inst => inst.meat / GetMaxMeat(inst);

// Lua 212-216
const OnChomped: Lua.OnChomped = (inst, data) => {
  const amount = data?.amount ?? 1;
  SetMeat(inst, Math.max(0, inst.meat - amount));
};

// Lua 237-241
const DisableBurnable: Lua.DisableBurnable = inst => {
  inst.components.burnable!.SetOnIgniteFn(undefined);
  inst.components.burnable!.SetOnExtinguishFn(undefined);
  inst.components.burnable!.SetOnBurntFn(undefined);
};

// Lua 269-279
const StartLunarMutation: Lua.StartLunarMutation = (inst, _loading) => {
  if (inst.persists) {
    if (inst.IsAsleep()) {
      ReplacePrefab(inst, inst.GetMutantPrefab()!);
    } else {
      DisableBurnable(inst);
      // There's only one state, no need to do a loading skip
      inst.sg.goToState('corpse_prerift_mutate', inst.GetMutantPrefab()!);
    }
  }
};

// Lua 281-284
const StartFadeTimer: Lua.StartFadeTimer = (inst, time) => {
  inst.SetPersistSource(PERSIST_FADE_TIMER_SOURCE, true);
  inst.components.timer.StartTimer(CORPSE_TIMERS.ERODE, time);
};

// Lua 294-300. Not ported (Lua 295-298): a puffin's corpse does not mutate.
const StartReviveMutateTimer: Lua.StartReviveMutateTimer = (inst, time) => {
  inst.components.timer.StartTimer(CORPSE_TIMERS.REVIVE_MUTATE, time);
};

// Lua 342-350. Not ported (Lua 343-345): TryGestaltMutateTaskOnSleep.
const OnEntitySleep: Lua.OnEntitySleep = inst => {
  if (inst.sg.hasStateTag('prerift_mutating')) {
    // Regular mutation
    // Timer is handled in timer finish.
    inst.mutate_task = inst.DoTaskInTime(0, () => inst.StartLunarMutation()); //Just do it instantly.
  }
};

// Lua 352-357
const OnEntityWake: Lua.OnEntityWake = inst => {
  if (inst.mutate_task !== undefined) {
    inst.mutate_task.Cancel();
    inst.mutate_task = undefined;
  }
};

// Lua 359-369. Not ported (Lua 364-365): the spawn_gestalt timer.
const OnTimerDone: Lua.OnTimerDone = (inst, data) => {
  if (!data) {
    return;
  }
  if (data.name === CORPSE_TIMERS.ERODE) {
    inst.RemovePersistSource(PERSIST_FADE_TIMER_SOURCE);
  } else if (data.name === CORPSE_TIMERS.REVIVE_MUTATE) {
    inst.StartLunarMutation();
  }
};

// Lua 379-382
const SetNonGestaltCorpse: Lua.SetNonGestaltCorpse = inst => {
  const { PRERIFT_MUTATION_SPAWN_DELAY_BASE, PRERIFT_MUTATION_SPAWN_DELAY_VARIANCE } = CONFIG.tuning;
  const revive_time = PRERIFT_MUTATION_SPAWN_DELAY_BASE + PRERIFT_MUTATION_SPAWN_DELAY_VARIANCE * Math.random();
  inst.StartReviveMutateTimer(revive_time);
};

// Lua 388-390
const WillMutate: Lua.WillMutate = inst =>
  inst.components.timer.TimerExists(CORPSE_TIMERS.REVIVE_MUTATE) || inst.IsMutating();

// Lua 392-394
const IsMutating: Lua.IsMutating = inst => inst.sg.hasAnyStateTag('prerift_mutating', 'lunarrift_mutating');

// Lua 396-398
const IsFading: Lua.IsFading = inst => inst._eroding_away === true;

// Lua 402-409. Not ported (Lua 406): the spawn_gestalt timer.
const CanErode: Lua.CanErode = inst =>
  !inst.persist_sources.Get() &&
  !inst.WillMutate() &&
  !inst.HasGestaltArriving() &&
  !inst.IsFading() &&
  (inst.components.burnable === undefined || !inst.components.burnable.IsBurning());

// Lua 411-415
const CheckPersist: Lua.CheckPersist = inst => {
  if (CanErode(inst)) {
    DoErode(inst);
  }
};

// Lua 417-422
const CancelPersistTask: Lua.CancelPersistTask = inst => {
  if (inst.check_persist_task !== undefined) {
    inst.check_persist_task.Cancel();
    inst.check_persist_task = undefined;
  }
};

// Lua 424-429
const SetPersistSource: Lua.SetPersistSource = (inst, source, persists) => {
  inst.persist_sources.SetModifier(inst, Number(persists), source);
  if (inst.persist_sources.Get()) {
    CancelPersistTask(inst);
  }
};

// Lua 431-435
const RemovePersistSource: Lua.RemovePersistSource = (inst, source) => {
  inst.persist_sources.RemoveModifier(inst, source);
  CancelPersistTask(inst);
  inst.check_persist_task = inst.DoTaskInTime(0, CheckPersist);
};

// Lua 449-463. Not ported (Lua 452-460): CORPSE_LOOT_OVERRIDES has only the bearger's fur.
const OverrideCorpseLoot: Lua.OverrideCorpseLoot = (_inst, lootprefab) => [lootprefab, 1];

// Lua 465-487
const ProcessCorpseLoot: Lua.ProcessCorpseLoot = inst => {
  const meat_perc = inst.GetMeatPercent();
  if (inst.meat_level >= 2) {
    // Multiple items, leave at least one of each at minimum
    if (inst.corpse_loot!.length > 1) {
      const num_loot = new Map<string, number>(); // [prefab] = num
      for (const loot of inst.corpse_loot!) {
        const [prefab, num] = OverrideCorpseLoot(inst, loot);
        num_loot.set(prefab, (num_loot.get(prefab) ?? 0) + num);
      }

      inst.corpse_loot = [];
      for (const [prefab, num] of num_loot) {
        for (let i = 1; i <= Math.max(1, Math.ceil(num * meat_perc)); i++) {
          inst.corpse_loot.push(prefab);
        }
      }
    } else if (Math.random() > meat_perc) {
      // Only one item, roll a chance to get rid of it.
      inst.corpse_loot = []; // Flush it out.
    }
  }
};

// Lua 489-496
const DropCorpseLoot: Lua.DropCorpseLoot = inst => {
  if (inst.corpse_loot !== undefined) {
    ProcessCorpseLoot(inst);
    inst.components.lootdropper.DropLoot(inst.getPosition(), inst.corpse_loot);
    inst.corpse_loot = undefined;
  }
};

/** easing.lua outQuad. */
const outQuad = (t: number, b: number, c: number, d: number): number => -c * (t / d) * (t / d - 2) + b;

// Lua 498-515
const OnSpawnedLoot: Lua.OnSpawnedLoot = (inst, data) => {
  const loot = data.loot;
  // If super ruined then do these effects!
  if (inst.meat_level >= 2) {
    const meat_perc = inst.meat / (inst.GetMeatPerLevel() * 2); // Only take into account two levels
    const perc_val = 0.1 + outQuad(meat_perc, 0, 0.9, 1);

    const { armor, perishable, fueled, finiteuses } = loot.components as Partial<
      Record<'armor' | 'perishable' | 'fueled' | 'finiteuses', { SetPercent(percent: number): void }>
    >;
    (armor ?? perishable ?? fueled ?? finiteuses)?.SetPercent(perc_val);
  }
};

/** Lua 617-812. The body is the definition's physics. */
function fn(sprites: { readonly archives: unknown }): HoundCorpseInstance {
  const inst = new HoundCorpseInstance(
    HOUNDCORPSE_ID,
    new SpriteState({ name: CONFIG.initialClip, held: true, billboard: true }),
  );

  inst.AddSoundEmitter();
  inst.AddDynamicShadow().SetSize(CONFIG.shadow.width, CONFIG.shadow.height);

  inst.SetFourFaced();

  const archives = sprites.archives as NonNullable<Parameters<SpriteState['setAnimState']>[1]>;
  inst.animstate = new AnimPlayback(
    new Map(Object.entries(CONFIG.clipSeconds)),
    name => inst.PushEvent(name),
    new Map(Object.values(CONFIG.clips).map(({ name, frames }) => [name, frames / CONFIG.clipSeconds[name]] as const)),
  );
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.BindPlayback(inst.animstate);
  inst.AnimState.DeclareAnimationAssets(CONFIG.archives.slice(0, 2), archives);
  inst.AnimState.SetBank(CONFIG.bank);
  inst.AnimState.SetBuild(CONFIG.buildArchive);
  inst.sprite.setAnimState(inst.AnimState.json, archives);
  inst.AnimState.PlayAnimation(CONFIG.clips.corpse.name);
  // SetFinalOffset(1)
  inst.sprite.setDepthOffset(CONFIG.finalOffset > 0);

  // "blocker" of MakeInventoryPhysics' branch, "creaturecorpse" and "deadcreature"
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  inst.creature = CONFIG.creature;
  inst.displaynamefn = DisplayNameFn;

  inst.is_corpse = true;

  inst.mutantprefab = CONFIG.mutantPrefab;
  inst.spawn_lunar_mutated_tuning = CONFIG.mutatedTuning;

  inst.StartLunarMutation = loading => StartLunarMutation(inst, loading);

  inst.WillMutate = () => WillMutate(inst);
  inst.IsMutating = () => IsMutating(inst);

  inst.IsFading = () => IsFading(inst);
  inst.HasGestaltArriving = () => HasGestaltArriving(inst);

  inst.GetMutantPrefab = () => GetMutantPrefab(inst);

  inst.SetAltBuild = build => SetAltBuild(inst, build);
  inst.SetAltBank = bank => SetAltBank(inst, bank);

  inst.StartFadeTimer = time => StartFadeTimer(inst, time);
  inst.StartReviveMutateTimer = time => StartReviveMutateTimer(inst, time);

  inst.SetNonGestaltCorpse = () => SetNonGestaltCorpse(inst);

  inst.DropCorpseLoot = () => DropCorpseLoot(inst);

  inst.meat_level = 1;
  inst.meat = GetMaxMeat(inst);

  inst.SetMeatPercent = pct => SetMeatPercent(inst, pct);
  inst.GetMeatPercent = () => GetMeatPercent(inst);
  inst.SetMeat = meat => SetMeat(inst, meat);
  inst.GetMaxMeat = () => GetMaxMeat(inst);
  inst.GetMeatPerLevel = () => GetMeatPerLevel(inst);

  inst.ListenForEvent('chomped', (_, data: EventData<'chomped'>) => OnChomped(inst, data));

  addComponent(inst, 'inspectable', Inspectable).getstatus = () => GetStatus(inst);

  addComponent(inst, 'sanityaura', SanityAura).aura = CONFIG.sanityAura;

  // Not ported (Lua 745): overridewinterlootprefabname; no winter's feast ornament drops from a hound.
  addComponent(inst, 'lootdropper', LootDropper);

  addComponent(inst, 'entitytracker', EntityTracker<PrefabInstance>);
  addComponent(inst, 'savedscale', SavedScale);

  const { burnTime, fxSymbol, fxOffset } = CONFIG.burnable;
  const [burnable] = MakeMediumBurnableCorpse(inst, burnTime, fxSymbol, fxOffset);
  burnable.SetOnIgniteFn(() => OnIgnited(inst));
  burnable.SetOnExtinguishFn(() => OnExtinguish(inst));
  burnable.SetOnBurntFn(() => OnBurnt(inst));

  // The corpse shares the living hound's graph, of whose states it enters only corpse_idle, corpse_hit and
  // corpse_prerift_mutate; they reach nothing that it lacks.
  inst.SetStateGraph(entity => HoundStateGraph(entity as unknown as HoundInstance));
  inst.sg.mem.noelectrocute = true;

  addComponent(inst, 'timer', Timer);
  inst.ListenForEvent('timerdone', (_, data: EventData<'timerdone'>) => OnTimerDone(inst, data));

  // SourceModifierList(inst, false, SourceModifierList.boolean): `a or b` of 0 and 1.
  inst.persist_sources = new SourceModifierList(0, Math.max);

  inst.SetPersistSource = (source, persists) => SetPersistSource(inst, source, persists);
  inst.RemovePersistSource = source => RemovePersistSource(inst, source);

  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad;

  inst.OnLoadPostPass = (_, newents, data) => OnLoadPostPass(inst, newents as never, data);

  inst.OnEntitySleep = OnEntitySleep;
  inst.OnEntityWake = OnEntityWake;

  MakeHauntableIgnite(inst);

  inst.ListenForEvent('loot_prefab_spawned', (_, data) => OnSpawnedLoot(inst, data as { loot: PrefabInstance }));

  // Not ported (Lua 809): TheWorld:PushEvent("ms_registercorpse", inst), to the corpsepersistmanager. Only the lunar
  // rift's warg and buzzards, not ported, give it a reason to keep corpses, so it would keep none.
  return inst;
}

/** The houndcorpse of the Prefab list, Lua 895-909. */
export function corpsePrefabs(): { [HOUNDCORPSE_ID]: PrefabEntityDefinition<HoundCorpseInstance> } {
  const { archives, buildArchive, bank, physics } = CONFIG;
  return {
    [HOUNDCORPSE_ID]: {
      fn: (_position, sprites) => fn(sprites),
      assets: {
        animationArchive: archives[0],
        extraAnimationArchives: [archives[1]],
        buildArchives: [buildArchive],
        bank,
      },
      physics: {
        make: (inst, radius) => MakeInventoryPhysics(inst, physics.mass, radius),
        radius: physics.radius,
      },
      // A dying hound, and a shown one's art with it, asks for it before it is spawned.
      loadsWithDependents: true,
    },
  };
}

export const corpseRegistration = {
  create: corpsePrefabs,
  families: { corpses: definePrefabIds([HOUNDCORPSE_ID], true) },
};
