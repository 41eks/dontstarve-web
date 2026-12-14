import { definePrefabIds } from './prefabRegistration';
import { addComponent } from './components';
import { SpriteState } from '@dontstarve-web/display';
import type { GetWatchWorldContent, WorldContentSignal, WorldNightmarePhase } from '@dontstarve-web/signals';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Inspectable } from '../../componets/src/dragonflySignatures';
import type { RoseInspectable } from '../../componets/src/pandoraschestSignatures';
import { MakeRoseTarget_CreateFuel_IncreasedHorror } from '../../componets/src/componentutil';
import { watchNightmarePhase } from './nightmarePhase';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { MakeObstaclePhysics } from './standardcomponents';
import type { WorldFx } from './world_fx';

export const ATRIUM_STATUE_ID = 'atrium_statue' as const;

export interface AtriumStatueWorld {
  readonly scheduler: GameTimeScheduler;
  /** Standalone contexts without world content have no nightmare phase. */
  readonly getWatchWorldContent?: GetWatchWorldContent;
  readonly fx?: Pick<WorldFx, 'spawn'>;
}

/** TUNING.MARBLEPILLAR_MINE */
const MARBLEPILLAR_MINE = 10;

export class AtriumStatueInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    roseinspectable: RoseInspectable;
  };
  /** inst._suffix: "_night" while the nightmare phase is wild. */
  declare _suffix: string;
  /** inst._phasetask: the delayed ShowPhaseState. */
  _phasetask?: EntityTask;
  /** TheWorld.state.nightmarephase, as of the statue's last waking moment. */
  _nightmarephase?: WorldContentSignal<WorldNightmarePhase>;
  declare SoundEmitter: SoundEmitter;
  readonly world: AtriumStatueWorld;

  constructor(world: AtriumStatueWorld) {
    // SetBank / SetBuild("atrium_statue"), PlayAnimation("idle_full") without looping.
    super(ATRIUM_STATUE_ID, new SpriteState({ name: 'idle_full', held: true, billboard: true }));
    this.world = world;
  }
}

function OnWorked(inst: AtriumStatueInstance, workleft: number): void {
  const anim =
    workleft < MARBLEPILLAR_MINE / 3 ? 'idle_low' : workleft < (MARBLEPILLAR_MINE * 2) / 3 ? 'idle_med' : 'idle_full';
  inst.AnimState.PlayAnimation(`${anim}${inst._suffix}`, true);
}

function DoFx(inst: AtriumStatueInstance): void {
  inst.SoundEmitter.PlaySound('dontstarve/common/ghost_spawn');
  inst.world.fx?.spawn('statue_transition_2', inst.position, [1, 2, 1]);
  inst.world.fx?.spawn('statue_transition', inst.position, [1, 1.5, 1]);
}

function ShowPhaseState(inst: AtriumStatueInstance, phase: WorldNightmarePhase, instant: boolean): void {
  inst._phasetask = undefined;
  if ((inst._suffix === '_night') !== (phase === 'wild')) {
    inst._suffix = phase === 'wild' ? '_night' : '';
    if (!instant) {
      DoFx(inst);
    }
  }
  // The source's workable is commented out, so it always passes MARBLEPILLAR_MINE.
  OnWorked(inst, MARBLEPILLAR_MINE);
}

function OnNightmarePhaseChanged(inst: AtriumStatueInstance, phase: WorldNightmarePhase, instant: boolean): void {
  inst._phasetask?.Cancel();
  if (instant || inst.IsAsleep()) {
    ShowPhaseState(inst, phase, true);
  } else {
    inst._phasetask = inst.DoTaskInTime(Math.random() * 2, () => ShowPhaseState(inst, phase, false));
  }
}

function OnEntitySleep(inst: AtriumStatueInstance): void {
  if (inst._phasetask) {
    inst._phasetask.Cancel();
    ShowPhaseState(inst, inst._nightmarephase?.value ?? 'none', true);
  }
}

/**
 * atrium_statue.lua MakeStatue("atrium_statue", false). Its workable and lootdropper are commented out in the source,
 * so the statue cannot be mined; it adds no tags, has no skins and writes no OnSave data.
 */
function fn(world: AtriumStatueWorld): AtriumStatueInstance {
  const inst = new AtriumStatueInstance(world);
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  inst.minimap.SetIcon('atrium_statue.png');
  addComponent(inst, 'inspectable', Inspectable);
  inst.OnEntitySleep = OnEntitySleep;
  inst._suffix = '';
  inst._nightmarephase = watchNightmarePhase(inst, world.getWatchWorldContent, OnNightmarePhaseChanged);
  OnNightmarePhaseChanged(inst, inst._nightmarephase?.value ?? 'none', true);
  MakeRoseTarget_CreateFuel_IncreasedHorror(inst);
  return inst;
}

/** The Prefab atrium_statue.lua returns for atrium_statue; atrium_statue_facing (savedrotation) is not ported. */
export function atriumStatuePrefabs(
  world: AtriumStatueWorld,
): Readonly<Record<typeof ATRIUM_STATUE_ID, PrefabEntityDefinition<AtriumStatueInstance>>> {
  return {
    [ATRIUM_STATUE_ID]: {
      fn: () => fn(world),
      assets: { animationArchive: 'atrium_statue.zip', buildArchives: ['atrium_statue.zip'], bank: 'atrium_statue' },
      assetOptions: { instancedAnimations: 'all' },
      physics: { make: MakeObstaclePhysics, radius: 0.45 },
    },
  };
}

export const atriumStatueRegistration = {
  create: atriumStatuePrefabs,
  families: { atriumStatues: definePrefabIds([ATRIUM_STATUE_ID], true) },
};
