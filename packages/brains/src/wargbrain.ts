import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import {
  ActionNode,
  BT,
  FAILED,
  FailIfSuccessDecorator,
  IfNode,
  PriorityNode,
  SUCCESS,
  WhileNode,
} from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Leash } from '../../behaviours/src/leash';
import { MinPeriod } from '../../behaviours/src/minperiod';
import { StandStill } from '../../behaviours/src/standstill';
import type { BrainEntity } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { luaFunction } from '../../componets/src/luaTrace';
import { WARG_CONFIG as CONFIG } from '../../prefab/src/generated/warg.schema';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { WargInstance } from '../../prefab/src/warg';
import type { WargletInstance } from '../../prefab/src/warglet';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';
import { FindEntity } from '../../behaviours/src/simutil';

/** The warglet uses SGhound. */
type Inst = WargInstance | WargletInstance;

/**
 * brains/wargbrain.lua, for the warg and the warglet. Not ported, as no ported warg has the "clay" tag:
 * TryReanimate (Lua 24-35) with the "Statue" node (Lua 67-68), and the "IsClay" node (Lua 115-122).
 */

// Lua 18-22
const CanSpawnChild = luaFunction(
  'CanSpawnChild',
  (inst: Inst): boolean =>
    inst.GetTimeAlive() > 5 && inst.NumHoundsToSpawn!(inst as never) > 0 && inst.components.combat.HasTarget(),
);

// Lua 39-41
const SEE_DIST = dstUnitsToWorld(CONFIG.brainConstants.SEE_DIST);
const CARCASS_TAGS = ['creaturecorpse'];
const CARCASS_NO_TAGS = ['NOCLICK', 'fire'];

const HALF = dstUnitsToWorld(0.5);
const ONE = dstUnitsToWorld(1);

export class WargBrain extends Brain<Inst> {
  /** A "creaturecorpse" of prefabs/corpses.lua. */
  carcass?: PrefabInstance;

  /** Lua 42-45. */
  SelectCarcass(): boolean {
    const { inst } = this;
    this.carcass = FindEntity(inst, SEE_DIST, undefined, CARCASS_TAGS, CARCASS_NO_TAGS) as unknown as
      | PrefabInstance
      | undefined;
    return this.carcass !== undefined;
  }

  /** Lua 47-51. */
  CheckCarcass(): boolean {
    const carcass = this.carcass!;
    return (
      !(carcass.components.burnable !== undefined && carcass.components.burnable.IsBurning()) &&
      carcass.isValid() &&
      carcass.hasTag('creaturecorpse')
    );
  }

  /** Lua 53-55. */
  GetCarcassPos() {
    return this.CheckCarcass() ? this.carcass!.getPosition() : undefined;
  }

  /** Lua 59-128. */
  protected override OnStart(): void {
    const { inst } = this;
    // SetBrain comes before AddComponent("combat"), as in fncommon.
    const combat = () => inst.components.combat;
    const ismutated = inst.hasTag('lunar_aligned');
    const reach = () => combat().GetHitRange() + this.carcass!.getPhysicsRadius(0);

    const root = new PriorityNode(
      [
        WhileNode(
          luaFunction('function@64', () => inst.sg.hasStateTag('intro_state')),
          'intro',
          new StandStill(inst),
        ),

        IfNode(
          luaFunction('function@70', () => !ismutated),
          'NormalPanic',
          PanicTrigger(inst),
        ),

        IfNode(
          luaFunction('function@73', () => !ismutated),
          'NormalElectricPanic',
          ElectricFencePanicTrigger(inst),
        ),

        new MinPeriod(
          inst,
          CONFIG.tuning.WARG_SUMMONPERIOD,
          true,
          IfNode(
            luaFunction('function@77', () => CanSpawnChild(inst)),
            'needs follower',
            // ActionNode:Visit drops what the action returns and always succeeds.
            new ActionNode(
              luaFunction('function@78', () => {
                if (!(inst.sg.hasStateTag('howling') || inst.sg.mem.dohowl)) {
                  inst.sg.handleEvent('dohowl');
                  if (inst.sg.hasStateTag('howling') || inst.sg.mem.dohowl) {
                    return SUCCESS;
                  }
                }
                return FAILED;
              }),
              'Summon Hound',
            ),
          ),
        ),

        //Eat carcass behaviour
        WhileNode(
          luaFunction(
            'function@90',
            () =>
              !ismutated &&
              (!combat().HasTarget() ||
                combat().GetLastAttackedTime() + CONFIG.tuning.HOUND_FIND_CARCASS_DELAY < GetTime()),
          ),
          'not attacked',
          IfNode(
            luaFunction('function@97', () => this.SelectCarcass()),
            'eat carcass',
            new PriorityNode(
              [
                new FailIfSuccessDecorator(
                  new Leash(
                    inst,
                    luaFunction('function@101', () => this.GetCarcassPos()),
                    luaFunction('function@102', () => reach() - HALF),
                    luaFunction('function@103', () => reach() - ONE),
                    true,
                  ),
                ),
                IfNode(
                  luaFunction('function@105', () => this.CheckCarcass() && !combat().InCooldown()),
                  'chomp',
                  new ActionNode(
                    luaFunction('function@106', () => {
                      inst.PushEventImmediate('chomp', { target: this.carcass });
                    }),
                  ),
                ),
                new FaceEntity(
                  inst,
                  luaFunction('function@108', () => this.carcass as unknown as BrainEntity | undefined),
                  luaFunction('function@109', () => this.CheckCarcass()),
                ),
              ],
              0.25,
            ),
          ),
        ),

        new ChaseAndAttack(inst),

        new Wander(inst),
      ],
      0.25,
    );

    this.bt = new BT(inst, root);
  }
}
