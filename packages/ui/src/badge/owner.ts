import type { ReadonlySignal } from '@dontstarve-web/signals';
import type { MeterBoat } from './boat-meter';

/** A stat component's delta event: health.lua / hunger.lua / sanity.lua DoDelta. */
export interface StatDeltaData {
  readonly oldpercent: number;
  readonly newpercent: number;
  readonly overtime?: boolean;
}

/** What StatusDisplays and its badges read from their owner: the player's tags, components and replicas. */
export interface BadgeEvents {
  gotnewattunement: { readonly proxy: { IsAttunableType(tag: string): boolean } };
  attunementlost: BadgeEvents['gotnewattunement'];
  healthdelta: StatDeltaData;
  hungerdelta: StatDeltaData;
  sanitydelta: StatDeltaData;
  werenessdelta: StatDeltaData;
  got_on_platform: MeterBoat;
  got_off_platform: MeterBoat;
  moisturedelta: { readonly old: number; readonly new: number };
}

export interface BadgeOwner {
  hasTag(tag: string): boolean;
  GetCurrentPlatform(): MeterBoat | undefined;
  ListenForEvent<E extends keyof BadgeEvents>(event: E, fn: (inst: unknown, data: BadgeEvents[E]) => void): () => void;
  readonly sg?: { hasStateTag(tag: string): boolean };
  /** player_classified isghostmode. */
  readonly ghostMode?: ReadonlySignal<boolean>;
  /** woodie.lua inst.weremode: WEREMODES.NONE (0) or the index of the form. No ported character has it yet. */
  readonly weremode?: ReadonlySignal<number>;
  readonly components: {
    readonly health?: {
      readonly maxhealth: number;
      readonly penalty: number;
      GetPercent(): number;
      IsHurt(): boolean;
    };
    readonly hunger?: { readonly max: number; GetPercent(): number; IsStarving(): boolean };
    readonly sanity?: {
      readonly max: number;
      GetPercent(): number;
      GetPercentWithPenalty(): number;
      GetPenaltyPercent(): number;
      GetSanityMode(): number;
      GetRateScale(): number;
      IsInsane(): boolean;
      IsEnlightened(): boolean;
    };
    /** oldager.lua: Wanda's years, which player_classified's oldager_yearpercent and GetOldagerRate carry in Lua. */
    readonly oldager?: { readonly damage_per_second: number; GetCurrentYearPercent(): number };
    /** wereness.lua: woodie.lua's GetWereness and GetWerenessDrainRate. */
    readonly wereness?: { readonly rate: number; GetPercent(): number };
    readonly moisture?: { GetMoisture(): number; GetMaxMoisture(): number; GetRateScale(): number };
    /** attuner.lua: a remote resurrector shows the effigy on the heart and, to a ghost, the resurrect button. */
    readonly attuner?: { HasAttunement(tag: string): boolean };
    readonly inventory?: { EquipHasTag(tag: string): boolean };
    /** sleepingbag.lua sets player_classified.issleephealing from its healthsleep while the bed holds a sleeper. */
    readonly sleepingbaguser?: { readonly bed?: { readonly healthsleep: boolean } };
  };
}
