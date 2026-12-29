// The predicates that the type table cannot read from TS or from the file at hand, and that always give a boolean: engine
// methods, methods of the Lua classes of the world, the stategraph and the entity, and global functions. A name belongs
// here only when every definition of it in the DST scripts gives true or false: one that can give nil
// (`return inst.sg and ...`) or another value stays out. engine-results.test.mjs checks the names against the scripts.
import { globalPath } from '../lua-extractor/constant-values.mjs';

const names = text => new Set(text.trim().split(/\s+/));

/** By receiver: a global, or a field that holds one engine object wherever it is read (`x.entity`, `x.Pathfinder`). */
export const RECEIVER_PREDICATES = new Map([
  ['TheNet', names('IsDedicated IsServerPaused IsOnlineMode GetIsServer GetIsClient GetIsHosting GetPVPEnabled')],
  ['TheShard', names('IsMaster IsSecondary IsMigrating')],
  ['TheInput', names('IsControlPressed IsKeyDown')],
  ['TheSim', names('HasPlayerSkeletons IsKeyDown GetDigitalControl')],
  [
    'TileGroupManager',
    names('IsLandTile IsOceanTile IsShallowOceanTile IsInvalidTile IsImpassableTile IsTemporaryTile IsNoiseTile'),
  ],
  ['Pathfinder', names('IsClear')],
  ['entity', names('IsValid IsVisible IsAwake HasTag HasAllTags HasAnyTag')],
]);

/**
 * By name alone, whatever the receiver (`map:IsOceanAtPoint(...)`, `x:IsValid()`), as only the classes listed define it.
 */
export const METHOD_PREDICATES = new Map([
  [
    'components/map.lua',
    names(`
      IsPassableAtPoint IsPassableAtPointWithPlatformRadiusBias IsAboveGroundAtPoint IsVisualGroundAtPoint
      IsLandTileAtPoint IsLandTileNoDocksAtPoint IsOceanTileAtPoint IsInvalidTileAtPoint IsImpassableTileAtPoint
      IsTemporaryTileAtPoint IsOceanAtPoint IsValidTileAtPoint IsDockAtPoint IsOceanIceAtPoint IsFarmableSoilAtPoint
      IsPointNearHole IsGroundTargetBlocked IsDeployPointClear IsDeployPointClear2 IsSurroundedByWater
      IsSurroundedByLand IsSurroundedByLandNoDocks IsInLunacyArea IsInMapBounds IsTileLandNoDocks IsTileOcean
      IsAboveGroundInSquare IsPointInSharkBoiArena IsPointInWagPunkArena IsPointInWagPunkArenaAndBarrierIsUp
      IsXZWithThicknessInWagPunkArena IsXZWithThicknessInWagPunkArenaAndBarrierIsUp IsWagPunkArenaBarrierUp
      IsPointInVaultRoom IsPointInVaultLobby IsPointInAnyVault IsPointInOrAdjacentToAnyVault
      CanTerraformAtPoint CanPlowAtPoint CanPlaceTurfAtPoint CanPlantAtPoint CanTillSoilAtPoint CanDeployAtPoint
      CanDeployPlantAtPoint CanDeployWallAtPoint CanDeployAtPointInWater CanDeployMastAtPoint CanDeployDockAtPoint
      CanDeployBoatAtPointInWater CanDeployWalkablePeripheralAtPoint CanPlacePrefabFilteredAtPoint CanCastAtPoint
      CanPointHaveAcidRain CanPointHaveQuaker HasAdjacentLandTile HasAdjacentTileFiltered
    `),
  ],
  ['stategraph.lua', names('HasStateTag HasAnyStateTag HasState')],
  ['entityscript.lua', names('IsValid IsOnValidGround IsOnPassablePoint IsOnOcean IsNear IsNearPlayer HasDebuff')],
  ['skilltreedata.lua', names('IsActivated')],
]);
const METHODS = new Set([...METHOD_PREDICATES.values()].flatMap(set => [...set]));

/** Global functions. */
export const GLOBAL_PREDICATES = names(`
  IsConsole IsNotConsole IsPS4 IsPS5 IsPSN IsXB1 IsSteam IsWin32 IsLinux IsRail IsPaused IsSimPaused
  IsLandTile IsOceanTile IsAnyPlayerInRangeSq IsAnyPlayerInRange IsAnyOtherPlayerNearInst
  CanEntitySeeInDark CanEntitySeeInStorm CanEntitySeePoint CanEntitySeeTarget
`);

/**
 * Methods of the engine and of the Lua classes of the world that give another value, by the field or global that holds
 * their receiver; '*' is any but a component. Each value lists the Lua results.
 */
const RESULTS = new Map([
  [
    '*',
    {
      GetSkinBuild: ['string | undefined'],
      GetSkinName: ['string | undefined'],
      GetTileAtPoint: ['number'],
      GetNearestPlayer: ['EntityScript | undefined'],
      GetDebuff: ['EntityScript | undefined'],
    },
  ],
  ['TheCamera', { GetDownVec: ['Vector3'], GetRightVec: ['Vector3'] }],
  ['entity', { AddPhysics: ['PhysicsState'] }],
  ['Physics', { GetVelocity: ['number', 'number', 'number'], GetMotorVel: ['number', 'number', 'number'] }],
]);
const GLOBAL_RESULTS = new Map([['VecUtil_Normalize', ['number', 'number']]]);

/** The types of the Lua results of a call by the names above; `receiver` as for isPredicateCall. */
export function engineResults({ base }, receiver) {
  if (base.type === 'Identifier') {
    return base.isLocal ? undefined : GLOBAL_RESULTS.get(base.name);
  }
  if (base.type !== 'MemberExpression' || base.indexer !== ':') {
    return undefined;
  }
  const method = base.identifier.name;
  const held = receiver?.type === 'MemberExpression' ? receiver.identifier.name : receiver && globalPath(receiver);
  const isComponent = receiver?.type === 'MemberExpression' && receiver.base.identifier?.name === 'components';
  const known = table => (table && Object.hasOwn(table, method) ? table[method] : undefined);
  return isComponent ? undefined : (known(RESULTS.get(held)) ?? known(RESULTS.get('*')));
}

/** Whether a call gives true or false by the names above. `receiver` is what its receiver holds (contracts.mjs initializer). */
export function isPredicateCall({ base }, receiver) {
  if (base.type === 'Identifier') {
    return !base.isLocal && GLOBAL_PREDICATES.has(base.name);
  }
  if (base.type !== 'MemberExpression' || base.indexer !== ':') {
    return false;
  }
  const method = base.identifier.name;
  const held = receiver?.type === 'MemberExpression' ? receiver.identifier.name : receiver && globalPath(receiver);
  // A component's own method of the name is what its class gives.
  const isComponent = receiver?.type === 'MemberExpression' && receiver.base.identifier?.name === 'components';
  return RECEIVER_PREDICATES.get(held)?.has(method) || (!isComponent && METHODS.has(method));
}
