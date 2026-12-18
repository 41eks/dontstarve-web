import { type StateGraphOwner, EventHandler, State, StateGraphInstance } from './stategraph.ts';
import type { StateDefinition } from './stategraph.ts';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { Vector3Like } from 'three';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';

export type NightmareRockStateName = 'idle' | 'raise' | 'lower' | 'conceal' | 'concealed' | 'reveal';
export type NightmareRockSound =
  | 'dontstarve/sanity/shadowrock_up'
  | 'dontstarve/sanity/shadowrock_down'
  | 'dontstarve/sanity/shadowrock_conseal'
  | 'dontstarve/sanity/shadowrock_reveal';

/** The nightmarerock.lua inst fields and methods SGnightmarerock.lua reads. */
export interface NightmareRockStateInst extends StateGraphOwner {
  readonly active: boolean;
  readonly conceal: boolean;
  readonly conceal_queued: boolean;
  readonly AnimState: InstanceAnimState;
  readonly SoundEmitter: Pick<SoundEmitter, 'PlaySound'>;
  readonly position: Vector3Like;
  /** SpawnPrefab(prefab).Transform:SetPosition(position), injected with the rock's world. */
  readonly world: { spawnPrefab(prefab: 'sanity_raise' | 'sanity_lower', position: Vector3Like): unknown };
  /** inst:OnActiveStateChanged(), a field the prefab assigns: called with the inst. */
  OnActiveStateChanged(inst: NightmareRockStateInst): void;
  OnConcealStateChanged(inst: NightmareRockStateInst): void;
  /** EntityScript:Hide() / Show() */
  Hide(): void;
  Show(): void;
}

const concealedOrQueued = (inst: NightmareRockStateInst) => inst.conceal || inst.conceal_queued;

const states: StateDefinition<NightmareRockStateInst, NightmareRockStateName>[] = [
  State<NightmareRockStateInst, NightmareRockStateName>({
    name: 'idle',
    tags: ['idle'],
    onenter: inst => inst.AnimState.PlayAnimation(inst.active ? 'idle_active' : 'idle_inactive'),
  }),
  State<NightmareRockStateInst, NightmareRockStateName>({
    name: 'raise',
    tags: ['idle', 'busy'],
    onenter: inst => {
      inst.OnActiveStateChanged(inst);
      inst.AnimState.PlayAnimation('raise');
      inst.SoundEmitter.PlaySound('dontstarve/sanity/shadowrock_up');
      inst.world.spawnPrefab('sanity_raise', inst.position);
    },
    events: [
      EventHandler('animover', inst => {
        if (concealedOrQueued(inst)) {
          inst.sg.goToState('conceal', true);
        } else {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State<NightmareRockStateInst, NightmareRockStateName>({
    name: 'lower',
    tags: ['idle', 'busy'],
    onenter: inst => {
      inst.OnActiveStateChanged(inst);
      inst.AnimState.PlayAnimation('lower');
      inst.SoundEmitter.PlaySound('dontstarve/sanity/shadowrock_down');
      inst.world.spawnPrefab('sanity_lower', inst.position);
    },
    events: [EventHandler('animover', inst => inst.sg.goToState(concealedOrQueued(inst) ? 'conceal' : 'idle'))],
  }),
  State<NightmareRockStateInst, NightmareRockStateName>({
    name: 'conceal',
    tags: ['hidden', 'busy'],
    onenter: (inst, fromRaise) => {
      inst.OnConcealStateChanged(inst);
      if (fromRaise) {
        inst.AnimState.PlayAnimation('lower_to_conceal');
        inst.SoundEmitter.PlaySound('dontstarve/sanity/shadowrock_down');
        inst.world.spawnPrefab('sanity_lower', inst.position);
      } else {
        inst.AnimState.PlayAnimation('conceal');
        inst.SoundEmitter.PlaySound('dontstarve/sanity/shadowrock_conseal');
      }
    },
    events: [EventHandler('animover', inst => inst.sg.goToState(inst.conceal_queued ? 'concealed' : 'reveal'))],
  }),
  State<NightmareRockStateInst, NightmareRockStateName>({
    name: 'concealed',
    tags: ['hidden', 'idle'],
    onenter: inst => inst.Hide(),
    onexit: inst => inst.Show(),
  }),
  State<NightmareRockStateInst, NightmareRockStateName>({
    name: 'reveal',
    tags: ['busy'],
    onenter: inst => {
      inst.OnConcealStateChanged(inst);
      inst.AnimState.PlayAnimation('reveal');
      inst.SoundEmitter.PlaySound('dontstarve/sanity/shadowrock_reveal');
    },
    events: [EventHandler('animover', inst => inst.sg.goToState(inst.conceal_queued ? 'conceal' : 'idle'))],
  }),
];

/** stategraphs/SGnightmarerock.lua, initial state `idle`. */
export class NightmareRockStateGraph extends StateGraphInstance<NightmareRockStateInst, NightmareRockStateName> {
  constructor(inst: NightmareRockStateInst, scheduler: GameTimeScheduler) {
    super(inst, states, [], scheduler);
    this.goToState('idle');
  }
}
