import { createMemo, createSignal, readonlySignal, type Memo, type ReadonlySignal } from '../../signals/src';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { Combat } from './combat';
import { NO_TAGS, type DerivedTags } from './derivedTags';
import type { GameTimeScheduler } from './gameTimeScheduler';
import type { Health } from './health';
import type { LuaFn } from './luaFn';
import { ComponentTimer } from './timer';

/** What MineTest finds: a visible entity with combat, and health when it has some. */
export interface MineTarget {
  readonly components: { readonly combat?: Combat; readonly health?: Health };
  hasTag(tag: string): boolean;
  IsVisible(): boolean;
}

/** The inst a Mine belongs to. */
export interface MineInst {
  readonly position: ReadonlyVector3;
  hasTag(tag: string): boolean;
  addTag(tag: string): void;
  removeTag(tag: string): void;
  ListenForEvent(event: string, fn: () => void): () => void;
  readonly TheSim: {
    FindEntities(
      position: ReadonlyVector3,
      radius: number,
      mustTags?: readonly string[],
      cantTags?: readonly string[],
      oneOfTags?: readonly string[],
    ): readonly object[];
  };
}

export type MineCallback<Inst> = LuaFn<[inst: Inst]>;
export type MineExplodeFn<Inst> = LuaFn<[inst: Inst, target: MineTarget | undefined]>;
export type MineTestTimeFn<Inst> = LuaFn<[inst: Inst], number>;
/** Mine:OnSave: sprung, inactive, or nothing for an armed mine. */
export type MineSaveData = { readonly sprung: true } | { readonly inactive: true };

// mine.lua's MineTest search. "_combat" is the combat replica's tag, which no TS entity carries: the found entities are
// checked for the combat component instead.
const mine_test_tags = ['monster', 'character', 'animal'];
const mine_no_tags = ['notraptrigger', 'flying', 'ghost', 'playerghost', 'spawnprotection'];

/** mine.lua mine_test_fn: alive and attackable. */
function mine_test_fn(dude: MineTarget): boolean {
  const { health, combat } = dude.components;
  return !(health?.IsDead() ?? false) && combat !== undefined && combat.CanBeAttacked();
}

/**
 * components/mine.lua: armed, sprung or inactive, with the periodic MineTest while armed. `radius` is in DST units and
 * `unitsPerMeter` converts it to world units. SetSearchTags / SetSearchTestFn are not ported: no ported mine sets them.
 */
export class Mine<Inst extends MineInst = MineInst> implements DerivedTags {
  readonly inst: Inst;
  radius?: number;
  alignment: string | undefined = 'player';
  target?: MineTarget;
  private onexplode?: MineExplodeFn<Inst>;
  private onreset?: MineCallback<Inst>;
  private onsetsprung?: MineCallback<Inst>;
  private ondeactivate?: MineCallback<Inst>;
  private testtimefn?: MineTestTimeFn<Inst>;
  private readonly sprung = createSignal(false);
  private readonly inactiveState = createSignal(true);
  private readonly derivedTagsMemo: Memo<readonly string[]>;
  readonly derivedTags: ReadonlySignal<readonly string[]>;
  /** testtask: DoPeriodicTask(period, MineTest, initialdelay), re-armed after each test while it is not cancelled. */
  private readonly testtask: ComponentTimer;
  private testPeriod = 0;
  readonly testTimer;
  private readonly unitsPerMeter: number;
  private readonly stopListening: readonly (() => void)[];

  constructor(inst: Inst, scheduler: GameTimeScheduler, unitsPerMeter = 1) {
    this.inst = inst;
    this.unitsPerMeter = unitsPerMeter;
    this.testtask = new ComponentTimer(scheduler, () => {
      this.testtask.start(this.testPeriod);
      this.MineTest();
    });
    this.testTimer = this.testtask.snapshot;
    // onissprung / oninactive: minesprung while sprung, mineactive while armed.
    this.derivedTagsMemo = createMemo(() =>
      this.sprung.get() ? ['minesprung'] : this.inactiveState.get() ? NO_TAGS : ['mineactive'],
    );
    this.derivedTags = readonlySignal(this.derivedTagsMemo);
    const DoDeactivate = () => this.Deactivate();
    this.stopListening = ['onputininventory', 'onpickup', 'teleported'].map(event =>
      inst.ListenForEvent(event, DoDeactivate),
    );
  }

  get issprung(): boolean {
    return this.sprung.value;
  }
  get inactive(): boolean {
    return this.inactiveState.value;
  }

  private MineTest(): void {
    if (this.radius === undefined) {
      return;
    }
    const notags =
      this.alignment === 'player'
        ? ['possessedbody', this.alignment, ...mine_no_tags]
        : this.alignment !== undefined
          ? [this.alignment, ...mine_no_tags]
          : mine_no_tags;
    // FindEntity(inst, radius, mine_test_fn, mine_must_tags, notags, mine_test_tags): the nearest visible match.
    const target = this.inst.TheSim.FindEntities(
      this.inst.position,
      this.radius * this.unitsPerMeter,
      [],
      notags,
      mine_test_tags,
    ).find((v): v is MineTarget => v !== this.inst && (v as MineTarget).IsVisible() && mine_test_fn(v as MineTarget));
    if (target !== undefined) {
      this.Explode(target);
    }
  }

  SetRadius(radius: number): void {
    this.radius = radius;
  }
  SetOnExplodeFn(fn: MineExplodeFn<Inst>): void {
    this.onexplode = fn;
  }
  SetOnSprungFn(fn: MineCallback<Inst>): void {
    this.onsetsprung = fn;
  }
  SetOnResetFn(fn: MineCallback<Inst>): void {
    this.onreset = fn;
  }
  SetOnDeactivateFn(fn: MineCallback<Inst>): void {
    this.ondeactivate = fn;
  }
  SetTestTimeFn(fn: MineTestTimeFn<Inst>): void {
    this.testtimefn = fn;
  }
  SetAlignment(alignment: string | undefined): void {
    this.alignment = alignment;
  }
  SetReusable(reusable: boolean): void {
    if (reusable) {
      this.inst.removeTag('mine_not_reusable');
    } else {
      this.inst.addTag('mine_not_reusable');
    }
  }

  Reset(): void {
    this.StopTesting();
    this.target = undefined;
    this.sprung.set(false);
    this.inactiveState.set(false);
    this.onreset?.(this.inst);
    this.StartTesting();
  }

  StartTesting(): void {
    const next_test_time = this.testtimefn ? this.testtimefn(this.inst) : 1 + Math.random();
    this.runTests(next_test_time, 0.9 + Math.random() * 0.1);
  }

  private runTests(period: number, initialdelay: number): void {
    this.testPeriod = period;
    this.testtask.start(initialdelay);
  }

  StopTesting(): void {
    this.testtask.stop();
  }

  private get testing(): boolean {
    return this.testtask.snapshot.value.status !== 'stopped';
  }

  /** While asleep the test runs every 10 seconds. */
  OnEntitySleep(): void {
    if (this.testing) {
      this.runTests(10, 10);
    }
  }

  OnEntityWake(): void {
    if (this.testing) {
      this.StopTesting();
      this.StartTesting();
    }
  }

  Deactivate(): void {
    this.StopTesting();
    this.sprung.set(false);
    this.inactiveState.set(true);
    this.ondeactivate?.(this.inst);
  }

  Spring(): void {
    this.inactiveState.set(false);
    this.sprung.set(true);
    this.StopTesting();
    this.onsetsprung?.(this.inst);
  }

  GetTarget(): MineTarget | undefined {
    return this.target;
  }

  /** ProfileStatsAdd is not ported. */
  Explode(target: MineTarget | undefined): void {
    this.StopTesting();
    this.target = target;
    this.sprung.set(true);
    this.inactiveState.set(false);
    this.onexplode?.(this.inst, target);
  }

  OnSave(): MineSaveData | undefined {
    return this.issprung ? { sprung: true } : this.inactive ? { inactive: true } : undefined;
  }

  OnLoad(data: Partial<{ sprung: boolean; inactive: boolean }>): void {
    if (data.sprung) {
      this.Spring();
    } else if (data.inactive) {
      this.Deactivate();
    } else {
      this.Reset();
    }
  }

  OnRemoveFromEntity(): void {
    this.StopTesting();
    for (const stop of this.stopListening) {
      stop();
    }
    this.inst.removeTag('mine_not_reusable');
    this.derivedTagsMemo.dispose();
  }
}
