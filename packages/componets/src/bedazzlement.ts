import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { AddDebuff } from '../../prefab/src/debuffs';
import { SPIDERDEN_CONFIG } from '../../prefab/src/generated/spiderden.schema';
import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';
import type { Growable } from './growable';
import type { GroundCreepEntity } from './groundcreep';
import { TheSim } from '../../prefab/src/TheSim';

const { tuning, sounds, stages, bedazzledIcon, hiddenSymbol } = SPIDERDEN_CONFIG;

/** Lua 65-66 */
const SPIDER_MUST_TAGS = SPIDERDEN_CONFIG.pacify.must;
const SPIDER_CANT_TAGS = SPIDERDEN_CONFIG.pacify.cant;

/** The den: its stage's clips, its stage, its creep source and the shaving flag Stop clears. */
export interface BedazzlementInst extends PrefabInstance {
  readonly components: PrefabInstance['components'] & { growable: Growable };
  readonly anims: { readonly idle: string; readonly bedazzle: string };
  readonly data: { readonly stage: number };
  readonly GroundCreepEntity?: GroundCreepEntity;
  shaving?: boolean;
}

export interface BedazzlementSave {
  bedazzled?: true;
}

/** Lua 1-3: components/bedazzlement.lua `Bedazzlement`, the bedazzled state of a spider den. */
export class Bedazzlement {
  private readonly inst: BedazzlementInst;
  private bedazzle_task?: EntityTask;

  constructor(inst: BedazzlementInst) {
    // Lua 2
    this.inst = inst;
  }

  /** Lua 5-36. */
  Start(): void {
    // Lua 7-9
    if (this.inst.hasTag('bedazzled')) {
      return;
    }

    // Lua 11-12
    this.inst.addTag('bedazzled');
    this.inst.sprite.setSymbolHidden(hiddenSymbol, false);

    // Lua 14-15
    this.inst.AnimState.PlayAnimation(this.inst.anims.bedazzle, false);
    this.inst.AnimState.PushAnimation(this.inst.anims.idle, true);

    // Lua 17
    this.inst.SoundEmitter?.PlaySound(sounds.bedazzle.event);

    // Lua 19
    this.inst.components.growable.StopGrowing();

    // Lua 21
    this.inst.minimap.SetIcon(bedazzledIcon);

    // Lua 23-28: delayed a frame to fix a loading issue
    if (this.inst.GetCurrentPlatform() === undefined) {
      this.inst.DoTaskInTime(0, () => {
        this.inst.GroundCreepEntity?.SetRadius(dstUnitsToWorld(tuning.SPIDERDEN_CREEP_RADIUS_BEDAZZLED));
      });
    }

    // Lua 30-33
    if (this.bedazzle_task !== undefined) {
      this.bedazzle_task.Cancel();
      this.bedazzle_task = undefined;
    }

    // Lua 35
    this.bedazzle_task = this.inst.DoPeriodicTask(tuning.BEDAZZLEMENT_RATE, () => this.PacifySpiders());
  }

  /** Lua 38-63. */
  Stop(): void {
    // Lua 39-41
    if (!this.inst.hasTag('bedazzled')) {
      return;
    }

    // Lua 43
    this.inst.SoundEmitter?.PlaySound(sounds.downgrade.event);

    // Lua 45-46
    this.inst.removeTag('bedazzled');
    this.inst.sprite.setSymbolHidden(hiddenSymbol, true);

    // Lua 48
    const stage = this.inst.data.stage;
    this.inst.minimap.SetIcon(stages[stage - 1]!.minimapIcon);

    // Lua 50-53
    if (this.inst.GetCurrentPlatform() === undefined) {
      this.inst.components.growable.StartGrowing();
      this.inst.GroundCreepEntity?.SetRadius(dstUnitsToWorld(tuning.SPIDERDEN_CREEP_RADIUS[stage - 1]!));
    }

    // Lua 55-57
    if (this.inst.shaving) {
      this.inst.shaving = undefined;
    }

    // Lua 59-62
    if (this.bedazzle_task !== undefined) {
      this.bedazzle_task.Cancel();
      this.bedazzle_task = undefined;
    }
  }

  /** Lua 67-80. */
  PacifySpiders(): void {
    // Lua 69-73: the queen's stage 4 counts as stage 3
    const den_tier = Math.min(this.inst.components.growable?.GetStage() ?? 1, 3);

    // Lua 75
    const ents = TheSim.FindEntities(
      this.inst.position.x,
      this.inst.position.y,
      this.inst.position.z,
      dstUnitsToWorld(tuning.BEDAZZLEMENT_RADIUS[den_tier - 1]!),
      SPIDER_MUST_TAGS,
      SPIDER_CANT_TAGS,
    );

    // Lua 77-79
    for (const spider of ents) {
      AddDebuff(spider, 'bedazzle_buff', 'bedazzle_buff');
    }
  }

  /** Lua 82-89; an empty table is left out of the record. */
  OnSave(): BedazzlementSave | undefined {
    return this.inst.hasTag('bedazzled') ? { bedazzled: true } : undefined;
  }

  /** Lua 91-95. */
  OnLoad(data: BedazzlementSave): void {
    if (data.bedazzled) {
      this.inst.DoTaskInTime(0, () => this.Start());
    }
  }
}
