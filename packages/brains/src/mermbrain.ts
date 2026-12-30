import { ItemEntity } from '@dontstarve-web/inventory';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { AvoidElectricFence } from '../../behaviours/src/avoidelectricfence';
import { ActionNode, BT, IfNode, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { ChattyNode } from '../../behaviours/src/chattynode';
import { DoAction } from '../../behaviours/src/doaction';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Follow } from '../../behaviours/src/follow';
import { Leash } from '../../behaviours/src/leash';
import { Panic } from '../../behaviours/src/panic';
import { RunAway } from '../../behaviours/src/runaway';
import { FindEntity, GetClosestInstWithTag } from '../../behaviours/src/simutil';
import type { BrainEntity } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import { SpringCombatMod } from '../../componets/src/combat';
import { luaFunction } from '../../componets/src/luaTrace';
import { MERM_CONFIG } from '../../prefab/src/generated/merm.schema';
import type { MermInstance as Inst } from '../../prefab/src/merm';
import { PrefabInstance } from '../../prefab/src/prefabInstance';
import { FindClosestPlayerToInst, FindPlayersInRange } from '../../prefab/src/simutil';
import { TheSim } from '../../prefab/src/TheSim';
import { TheWorld } from '../../prefab/src/TheWorld';
import { BufferedAction } from '../../stategraphs/src/bufferedaction';
import { performPickupAction } from '../../stategraphs/src/pickup';
import { Brain } from './brain';
import { NodeAssistLeaderDoAction, PanicTrigger, PanicWhenScared, ShouldAvoidElectricFence } from './braincommon';

/** brains/mermbrain.lua. */
const config = MERM_CONFIG.brain;

/** A player as the trader and the healer tests read it: the action it is on its way to do. */
type Actor = Parameters<Inst['components']['trader']['IsTryingToTradeWithMe']>[0];

/** The tool shed's own functions; merm_toolshed is not ported, so nothing has its tags yet. */
interface ToolShed extends PrefabInstance {
  CanSupply(): boolean;
}

/** Lua 46-52, 61-67: GetBufferedAction, else what the controller is about to do. */
function GetPlayerAction(player: PrefabInstance): readonly [act: string | undefined, target: object | undefined] {
  const actor = player as Actor;
  const controller = actor.components?.playercontroller;
  const act = actor.getBufferedAction ? actor.getBufferedAction() : controller?.bufferedAction;
  if (act) {
    return [act.action, act.target];
  }
  return controller?.GetRemoteInteraction?.() ?? [undefined, undefined];
}

/** BufferedAction(inst, item, ACTIONS.PICKUP). */
const pickup = (inst: Inst, item: ItemEntity) =>
  new BufferedAction(
    'PICKUP',
    () => performPickupAction(item, inst),
    () => inst.isValid() && item.isValid(),
    { target: item },
  );

// Lua 38-40
const GetLeader = luaFunction('GetLeader', (inst: Inst): PrefabInstance | undefined =>
  inst.components.follower.GetLeader(),
);

// Lua 42-64
const GetHealerFn = luaFunction('GetHealerFn', (inst: Inst): PrefabInstance | undefined => {
  const players = FindPlayersInRange(inst.getPosition(), dstUnitsToWorld(config.TRADE_DIST), true);
  const leader = GetLeader(inst);
  for (const v of players) {
    if ((v === leader || v.hasTag('merm')) && !inst.components.combat.TargetIs(v)) {
      const [act, target] = GetPlayerAction(v);
      if (target === inst && act === 'HEAL') {
        return v;
      }
    }
  }
  return undefined;
});

// Lua 66-77
const KeepHealerFn = luaFunction('KeepHealerFn', (inst: Inst, target: PrefabInstance): boolean => {
  if ((target === GetLeader(inst) || target.hasTag('merm')) && !inst.components.combat.TargetIs(target)) {
    const [act, acttarget] = GetPlayerAction(target);
    return acttarget === inst && act === 'HEAL';
  }
  return false;
});

// Lua 79-87
const GetTraderFn = luaFunction('GetTraderFn', (inst: Inst): PrefabInstance | undefined => {
  const players = FindPlayersInRange(inst.getPosition(), dstUnitsToWorld(config.TRADE_DIST), true);
  for (const v of players) {
    if (inst.components.trader.IsTryingToTradeWithMe(v as Actor)) {
      return v;
    }
  }
  return undefined;
});

// Lua 89-91
const KeepTraderFn = luaFunction('KeepTraderFn', (inst: Inst, target: PrefabInstance): boolean =>
  inst.components.trader.IsTryingToTradeWithMe(target as Actor),
);

// Lua 93-103
const GetFaceTargetFn = luaFunction('GetFaceTargetFn', (inst: Inst): PrefabInstance | undefined => {
  if (inst.components.timer.TimerExists('dontfacetime')) {
    return undefined;
  }
  const leader = GetLeader(inst);
  const shouldface = leader ?? FindClosestPlayerToInst(inst, dstUnitsToWorld(config.SEE_PLAYER_DIST), true);
  if (shouldface && !inst.components.timer.TimerExists('facetime')) {
    inst.components.timer.StartTimer('facetime', config.FACETIME_BASE + Math.random() * config.FACETIME_RAND);
  }
  return shouldface;
});

// Lua 105-115
const KeepFaceTargetFn = luaFunction('KeepFaceTargetFn', (inst: Inst, target: PrefabInstance): boolean => {
  if (inst.components.timer.TimerExists('dontfacetime')) {
    return false;
  }
  const leader = GetLeader(inst);
  const keepface =
    (leader !== undefined && leader === target) ||
    (target.isValid() && inst.IsNear(target, dstUnitsToWorld(config.SEE_PLAYER_DIST)));
  if (!keepface) {
    inst.components.timer.StopTimer('facetime');
  }
  return keepface;
});

// Lua 117-119
const GetRunAwayTarget = luaFunction(
  'GetRunAwayTarget',
  (inst: Inst) => inst.components.combat.target as PrefabInstance | undefined,
);

// Lua 121-123
const EATFOOD_MUST_TAGS = ['edible_VEGGIE'];
const EATFOOD_CANT_TAGS = ['INLIMBO', 'outofreach'];
const SCARY_TAGS = ['scarytoprey'];
// Lua 124-153
const EatFoodAction = luaFunction('EatFoodAction', (inst: Inst) => {
  if (inst.sg.hasStateTag('waking')) {
    return undefined;
  }

  const { inventory, eater } = inst.components;
  let target: ItemEntity | undefined = inventory.FindItem(item => item.hasTag('moonglass_piece') || eater.CanEat(item));

  const leader = GetLeader(inst);
  if (target === undefined && leader === undefined) {
    const found = FindEntity(
      inst,
      dstUnitsToWorld(config.SEE_FOOD_DIST),
      item => item instanceof ItemEntity && eater.CanEat(item),
      EATFOOD_MUST_TAGS,
      EATFOOD_CANT_TAGS,
    ) as ItemEntity | undefined;
    //check for scary things near the food
    if (
      found !== undefined &&
      GetClosestInstWithTag(SCARY_TAGS, found, dstUnitsToWorld(config.SEE_PLAYER_DIST)) === undefined &&
      found.IsOnValidGround() // NOTE this ValidGround check should be removed if merms start swimming
    ) {
      target = found;
    }
  }
  if (target !== undefined) {
    const food = target;
    return CreateBufferedAction(inst, food, 'EAT', undefined, undefined, () => {
      const { owner } = food.components.inventoryitem;
      return !owner || (owner as unknown) === inst;
    });
  }
  return undefined;
});

// Merm king things
// Lua 158-170
const IsThroneValid = luaFunction('IsThroneValid', (inst: Inst): boolean => {
  const { mermkingmanager } = TheWorld.components;
  if (mermkingmanager) {
    const throne = mermkingmanager.GetThrone(inst);
    return (
      throne !== undefined &&
      throne.isValid() &&
      !throne.components.burnable?.IsBurning() &&
      !throne.hasTag('burnt') &&
      mermkingmanager.ShouldGoToThrone(inst, throne)
    );
  }

  return false;
});

// Lua 172-183
const GOTOTHRONE_TAGS = ['mermthrone'];
const ShouldGoToThrone = luaFunction('ShouldGoToThrone', (inst: Inst): boolean => {
  const { mermkingmanager } = TheWorld.components;
  if (!mermkingmanager) {
    return false;
  }

  const throne =
    mermkingmanager.GetThrone(inst) ??
    (FindEntity(inst, dstUnitsToWorld(config.SEE_THRONE_DISTANCE), undefined, GOTOTHRONE_TAGS) as
      | PrefabInstance
      | undefined);

  return throne !== undefined && mermkingmanager.ShouldGoToThrone(inst, throne);
});

// Lua 185-192
const GetThronePosition = luaFunction('GetThronePosition', (inst: Inst) =>
  TheWorld.components.mermkingmanager?.GetThrone(inst)?.getPosition(),
);

// Lua 196-199
const TOOLSHED_ONEOF_TAGS = ['merm_toolshed', 'merm_toolshed_upgraded'];
const MERM_TOOL_CANT_TAGS = ['INLIMBO'];
const MERM_TOOL_ONEOF_TAGS = ['merm_tool', 'merm_tool_upgraded'];

// Lua 201-203
const IsHandEquip = luaFunction(
  'IsHandEquip',
  (item: ItemEntity): boolean => item.components.equippable?.equipslot === 'hand',
);

// Lua 205-220
const NeedsTool = luaFunction('NeedsTool', (inst: Inst): boolean => {
  const { inventory } = inst.components;
  if (inventory.GetEquippedItem('hand') !== null) {
    return false;
  }
  return inventory.FindItem(IsHandEquip) === undefined;
});

// Lua 222-247
const GetClosestToolShed = luaFunction('GetClosestToolShed', (inst: Inst, dist?: number): ToolShed | undefined => {
  dist = dist ?? dstUnitsToWorld(config.FIND_SHED_RANGE);

  const { x, z } = inst.getPosition();
  const ents = TheSim.FindEntities(x, 0, z, dist, undefined, undefined, TOOLSHED_ONEOF_TAGS) as ToolShed[];

  let shed: ToolShed | undefined;

  for (const ent of ents) {
    if (ent.CanSupply()) {
      if (ent.hasTag('merm_toolshed_upgraded')) {
        return ent; // High priority.
      }

      shed ??= ent;
    }
  }

  return shed;
});

// Lua 249-257
const GetClosestToolShedPosition = luaFunction('GetClosestToolShedPosition', (inst: Inst, dist?: number) => {
  const shed = GetClosestToolShed(inst, dist);
  return shed !== undefined ? inst.GetPositionAdjacentTo(shed, shed.getPhysicsRadius(0)) : undefined;
});

// Lua 259-265
const NeedsToolAndFoundTool = luaFunction('NeedsToolAndFoundTool', (inst: Inst): boolean => {
  if (!NeedsTool(inst)) {
    return false;
  }

  return GetClosestToolShed(inst) !== undefined;
});

// Lua 267-277. It pushes the event and returns no action.
const CollectTool = luaFunction('CollectTool', (inst: Inst): undefined => {
  if (!NeedsTool(inst)) {
    return undefined;
  }

  const shed = GetClosestToolShed(inst, dstUnitsToWorld(2.5));

  if (shed !== undefined) {
    inst.PushEvent('merm_use_building', { target: shed });
  }
  return undefined;
});

// Lua 279-306
const PickupTool = luaFunction('PickupTool', (inst: Inst) => {
  if (inst.sg.hasStateTag('busy')) {
    return undefined;
  }

  if (NeedsTool(inst)) {
    const { x, z } = inst.getPosition();
    const ents = TheSim.FindEntities(
      x,
      0,
      z,
      dstUnitsToWorld(config.FIND_SHED_RANGE),
      undefined,
      MERM_TOOL_CANT_TAGS,
      MERM_TOOL_ONEOF_TAGS,
    ) as unknown as ItemEntity[];

    let tool: ItemEntity | undefined;

    for (const ent of ents) {
      if (ent.hasTag('merm_tool_upgraded')) {
        return pickup(inst, ent); // High priority.
      }

      tool = ent;
    }

    return tool !== undefined ? pickup(inst, tool) : undefined;
  }
  return undefined;
});

// Lua 308-312
const HasDigTool = luaFunction('HasDigTool', (inst: Inst): boolean => {
  const tool = inst.components.inventory.GetEquippedItem('hand');
  return tool?.components.tool?.CanDoAction('DIG') === true;
});

// Lua 316-329
const GoHomeAction = luaFunction('GoHomeAction', (inst: Inst) => {
  if (inst.components.combat.target !== undefined) {
    return undefined;
  }

  const home = inst.components.homeseeker?.home;

  return home !== undefined && home.isValid() && !home.components.burnable?.IsBurning() && !home.hasTag('burnt')
    ? CreateBufferedAction(inst, home, 'GOHOME')
    : undefined;
});

// Lua 331-342
const ShouldGoHome = luaFunction('ShouldGoHome', (inst: Inst): boolean => {
  if (!inst.world.isDay || GetLeader(inst) !== undefined) {
    return false;
  }

  // One merm should stay outside.
  const home = inst.components.homeseeker?.home;
  const childspawner = home?.components.childspawner;

  return home === undefined || childspawner === undefined || childspawner.CountChildrenOutside() > 1;
});

// Lua 344-349
const IsHomeOnFire = luaFunction(
  'IsHomeOnFire',
  (inst: Inst): boolean => inst.components.homeseeker?.home?.components.burnable?.IsBurning() === true,
);

// Lua 351-357
const GetNoLeaderHomePos = luaFunction('GetNoLeaderHomePos', (inst: Inst) =>
  GetLeader(inst) !== undefined ? undefined : inst.components.knownlocations.GetLocation('home'),
);

// Lua 359-362. A contestant always has its stage.
const CurrentContestTarget = luaFunction('CurrentContestTarget', (inst: Inst): PrefabInstance => {
  const stage = inst.npc_stage!;
  return stage.current_contest_target ?? stage;
});

// Lua 364-368
const MarkPost = luaFunction('MarkPost', (inst: Inst) =>
  inst.yotb_post_to_mark !== undefined ? CreateBufferedAction(inst, inst.yotb_post_to_mark, 'MARK') : undefined,
);

// Lua 370-377
const CollectPrize = luaFunction('CollectPrize', (inst: Inst) => {
  const prize = inst.yotb_prize_to_collect;
  if (prize !== undefined) {
    const { y } = prize.getPosition();
    if (y < dstUnitsToWorld(0.1) && y > dstUnitsToWorld(-0.1) && !prize.hasTag('INLIMBO')) {
      return pickup(inst, prize);
    }
  }
  return undefined;
});

// Lua 379-386, in world units.
const TargetFollowDistFn = luaFunction('TargetFollowDistFn', (inst: Inst): number => {
  const loyalty = inst.components.follower.GetLoyaltyPercent();
  const boatmod = inst.GetCurrentPlatform() !== undefined ? 0.2 : 1.0;
  // As loyalty rises the further out the follower will potentially stay back.
  // If on a boat lower max range.
  // Randomize the range from min to max with the bias modulation.
  return dstUnitsToWorld(
    (config.MAX_FOLLOW_DIST - config.MIN_FOLLOW_DIST) * (1.0 - loyalty) * boatmod * Math.random() +
      config.MIN_FOLLOW_DIST,
  );
});

// Not ported (Lua 390-428): shouldanswercall, Getcalledofferingpot and answercall, which walk a wild merm to an
// offering_pot (prefabs/offering_pot.lua: merm_caller, AnswerCall), a skill tree structure that is not ported.

export class MermBrain extends Brain<Inst> {
  protected override OnStart(): void {
    OnStart(this);
  }
}

/** FaceEntity(self.inst, getfn, keepfn). */
const face = (
  inst: Inst,
  getfn: (inst: Inst) => PrefabInstance | undefined,
  keepfn: (inst: Inst, target: PrefabInstance) => boolean,
) =>
  new FaceEntity(
    inst,
    () => getfn(inst),
    (_, target: BrainEntity) => keepfn(inst, target as PrefabInstance),
  );

// Lua 432-556
const OnStart = luaFunction('MermBrain:OnStart', (self: MermBrain): void => {
  const inst = self.inst;
  const in_contest = WhileNode(
    () => inst.hasTag('NPC_contestant'),
    'In contest',
    new PriorityNode(
      [
        new DoAction(inst, () => CollectPrize(inst), 'collect prize', true),
        new DoAction(inst, () => MarkPost(inst), 'mark post', true),
        WhileNode(
          () => inst.components.timer.TimerExists('contest_panic'),
          'Panic Contest',
          new ChattyNode(inst, 'MERM_TALK_CONTEST_PANIC', new Panic(inst)),
        ),
        new ChattyNode(
          inst,
          'MERM_TALK_CONTEST_OOOH',
          face(inst, CurrentContestTarget, _inst => CurrentContestTarget(_inst) !== undefined),
          5,
          15,
        ),
      ],
      0.1,
    ),
  );

  const NODES = new PriorityNode(
    [
      IfNode(
        () => TheWorld.components.mermkingmanager?.king !== undefined,
        'Panic, With King',
        PanicWhenScared(inst, 0.25, 'MERM_TALK_PANICBOSS_KING'),
      ),
      IfNode(
        () => TheWorld.components.mermkingmanager?.king === undefined,
        'Panic, With No King',
        PanicWhenScared(inst, 0.25, 'MERM_TALK_PANICBOSS'),
      ),
      PanicTrigger(inst),

      WhileNode(
        () => ShouldAvoidElectricFence(inst),
        'Shocked',
        new ChattyNode(inst, 'MERM_TALK_PANICELECTRICITY', new AvoidElectricFence(inst)),
      ),

      new ChattyNode(inst, 'MERM_TALK_GET_HEALED', face(inst, GetHealerFn, KeepHealerFn)),

      new DoAction(inst, () => PickupTool(inst), 'collect tool', true),

      IfNode(
        () => NeedsToolAndFoundTool(inst),
        'needs a tool',
        new PriorityNode(
          [
            new Leash(inst, () => GetClosestToolShedPosition(inst), dstUnitsToWorld(2.1), dstUnitsToWorld(2), true),
            new DoAction(inst, () => CollectTool(inst), 'collect tool', true),
          ],
          0.25,
        ),
      ),

      WhileNode(
        () => inst.components.combat.target === undefined || !inst.components.combat.InCooldown(),
        'Attack Momentarily',
        new ChaseAndAttack(
          inst,
          SpringCombatMod(config.MAX_CHASE_TIME),
          SpringCombatMod(config.MAX_CHASE_DIST) * WORLD_SCALE,
        ),
      ),
      WhileNode(
        () => inst.components.combat.target !== undefined && inst.components.combat.InCooldown(),
        'Dodge',
        new RunAway(
          inst,
          { getfn: () => GetRunAwayTarget(inst) },
          dstUnitsToWorld(config.RUN_AWAY_DIST),
          dstUnitsToWorld(config.STOP_RUN_AWAY_DIST),
        ),
      ),

      in_contest,

      // NOTES(JBK): Leave this above throne task so the Merm eats the food given.
      new ChattyNode(inst, 'MERM_TALK_FIND_FOOD', new DoAction(inst, () => EatFoodAction(inst), 'Eat Food')),

      WhileNode(
        () => ShouldGoToThrone(inst) && inst.components.combat.target === undefined,
        'Should Go To Throne',
        new PriorityNode(
          [
            new Leash(inst, () => GetThronePosition(inst), dstUnitsToWorld(0.2), dstUnitsToWorld(0.2), true),
            IfNode(
              () => IsThroneValid(inst),
              'Is Throne Valid',
              new ActionNode(() => inst.PushEvent('onarrivedatthrone')),
            ),
          ],
          0.25,
        ),
      ),

      // Not ported (Lua 502-506): "Garden with tool", NodeAssistLeaderDoAction's TILL (see AssistLeaderDefaults).

      WhileNode(
        () => HasDigTool(inst),
        'dig stump with tool',
        NodeAssistLeaderDoAction(self, {
          action: 'DIG', // Required.
          chatterstring: 'MERM_TALK_HELP_CHOP_WOOD',
        }),
      ),

      NodeAssistLeaderDoAction(self, {
        action: 'CHOP', // Required.
        chatterstring: 'MERM_TALK_HELP_CHOP_WOOD',
      }),

      NodeAssistLeaderDoAction(self, {
        action: 'MINE', // Required.
        chatterstring: 'MERM_TALK_HELP_MINE_ROCK',
      }),

      // Not ported (Lua 524-528): "answering call", the offering_pot's, as above.

      new ChattyNode(inst, 'MERM_TALK_FIND_FOOD', face(inst, GetTraderFn, KeepTraderFn)),

      new ChattyNode(
        inst,
        'MERM_TALK_FOLLOWWILSON',
        new Follow(
          inst,
          () => GetLeader(inst),
          dstUnitsToWorld(config.MIN_FOLLOW_DIST),
          () => TargetFollowDistFn(inst),
          dstUnitsToWorld(config.MAX_FOLLOW_DIST),
          undefined,
          true,
        ),
      ),

      IfNode(
        () => GetLeader(inst) !== undefined,
        'Has A Leader',
        new ChattyNode(inst, 'MERM_TALK_FOLLOWWILSON', face(inst, GetFaceTargetFn, KeepFaceTargetFn)),
      ),

      WhileNode(() => IsHomeOnFire(inst), 'Home On Fire', new Panic(inst)),

      WhileNode(
        () => ShouldGoHome(inst),
        'Should Go Home',
        new DoAction(inst, () => GoHomeAction(inst), 'Go Home', true),
      ),

      face(inst, GetFaceTargetFn, KeepFaceTargetFn),
      new Wander(inst, () => GetNoLeaderHomePos(inst), dstUnitsToWorld(config.MAX_WANDER_DIST)),
    ],
    0.25,
  );

  const root = new PriorityNode([WhileNode(() => !inst.sg.hasStateTag('jumping'), 'pause for jump', NODES)], 0.25);

  self.bt = new BT(inst, root);
});
