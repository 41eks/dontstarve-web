import type { InventoryStore } from './inventory';
import { SPECIFIC_BLUEPRINT_IDS } from '@dontstarve-web/prefab/blueprint';
import { isPlacedRecipeProduct } from '../packages/componets/src/recipes';
import { DumpEntity, GetDebugEntity, SetDebugEntity, tostring } from '../packages/prefab/src/debughelpers';
import type { AnyPrefabInstance } from '../packages/prefab/src/prefabInstance';
import type { NightmareClock, NightmarePhase } from '../packages/componets/src/nightmareclock';
import type { LightningMode } from '../packages/componets/src/weather';

export interface DebugCommandResult {
  ok: boolean;
  message: string;
}

interface GiveCommand {
  itemId: string;
  count: number;
}

type ParsedCommand =
  | { type: 'give'; give: GiveCommand }
  | { type: 'spawn'; prefabId: string }
  | { type: 'save' }
  | { type: 'lightning' }
  | { type: 'select' }
  | { type: 'dump' }
  | { type: 'sanity'; percent: number }
  | { type: 'teleport'; x: number; z: number }
  | { type: 'gonext'; prefabId: string }
  /** No phase is ms_nextnightmarephase. */
  | { type: 'nightmare'; phase?: NightmarePhase }
  | { type: 'lightningmode'; mode: LightningMode };

const GIVE_COMMAND = /^\s*c_give\s*[(（]\s*(["'])([^"']+)\1\s*(?:[,，]\s*(\d+)\s*)?[)）]\s*;?\s*$/;
const SPAWN_COMMAND = /^\s*c_spawn\s*[(（]\s*(["'])([^"']+)\1\s*[)）]\s*;?\s*$/;
const GONEXT_COMMAND = /^\s*c_gonext\s*[(（]\s*(["'])([^"']+)\1\s*[)）]\s*;?\s*$/;
const SAVE_COMMAND = /^\s*c_save\s*[(（]\s*[)）]\s*;?\s*$/;
const LIGHTNING_COMMAND = /^\s*c_lightning\s*[(（]\s*[)）]\s*;?\s*$/;
const SELECT_COMMAND = /^\s*c_select\s*[(（]\s*[)）]\s*;?\s*$/;
const DUMP_COMMAND = /^\s*c_dump\s*[(（]\s*[)）]\s*;?\s*$/;
const SANITY_COMMAND = /^\s*c_setsanity\s*[(（]\s*(\d+(?:\.\d*)?|\.\d+)\s*[)）]\s*;?\s*$/;
const NUMBER = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?`;
/** ThePlayer.Transform:SetPosition(x, y, z): the source console's player teleport; the player lands at y = 0. */
const TELEPORT_COMMAND = new RegExp(
  String.raw`^\s*ThePlayer\s*\.\s*Transform\s*:\s*SetPosition\s*[（(]\s*(${NUMBER})\s*[，,]\s*(${NUMBER})\s*[，,]\s*(${NUMBER})\s*[)）]\s*;?\s*$`,
);

/** TheWorld:PushEvent("ms_setnightmarephase", phase) and TheWorld:PushEvent("ms_nextnightmarephase"). */
const NIGHTMARE_COMMAND =
  /^\s*TheWorld\s*:\s*PushEvent\s*[（(]\s*(["'])(?:ms_nextnightmarephase\1|ms_setnightmarephase\1\s*[，,]\s*(["'])(calm|warn|wild|dawn)\2)\s*[)）]\s*;?\s*$/;

/** TheWorld:PushEvent("ms_setlightningmode", mode), with one of weather.lua's LIGHTNING_MODE_NAMES. */
const LIGHTNING_MODE_COMMAND =
  /^\s*TheWorld\s*:\s*PushEvent\s*[（(]\s*(["'])ms_setlightningmode\1\s*[，,]\s*(["'])(rain|snow|any|always|never)\2\s*[)）]\s*;?\s*$/;

/** The cave world's nightmareclock, which listens for those events. */
export type DebugNightmareClock = Pick<NightmareClock, 'SetPhase' | 'NextPhase'>;
export type DebugSpawnPrefab = (prefabId: string) => boolean | Promise<boolean>;
/** TheWorld:PushEvent("ms_sendlightningstrike", ThePlayer:GetPosition()). */
export type DebugSendLightning = () => void | Promise<void>;
export type DebugSaveGame = () => void | Promise<void>;
/** TheWorld:PushEvent("ms_setlightningmode", mode), which the surface's weather listens for. */
export type DebugSetLightningMode = (mode: LightningMode) => void;
/** ThePlayer.Transform:SetPosition(x, y, z): the player lands at y = 0, so only x and z move it. */
export type DebugTeleportPlayer = (x: number, z: number) => void | Promise<void>;
/** c_findnext's result: the next live instance of the prefab and where to stand. */
export interface DebugNextEntity {
  readonly x: number;
  readonly z: number;
}
/** What c_select and c_dump need of the running game. */
export interface DebugConsoleWorld {
  /** consolecommands.lua ConsoleWorldEntityUnderMouse */
  ConsoleWorldEntityUnderMouse(): AnyPrefabInstance | undefined;
  /** Lua's print */
  print(line: string): void;
}
export type DebugFindNextEntity = (prefabId: string) => DebugNextEntity | undefined;

export async function executeDebugCommand(
  command: string,
  inventory: InventoryStore,
  spawnPrefab?: DebugSpawnPrefab,
  saveGame?: DebugSaveGame,
  setSanity?: (percent: number) => void,
  sendLightning?: DebugSendLightning,
  teleportPlayer?: DebugTeleportPlayer,
  findNextEntity?: DebugFindNextEntity,
  nightmareclock?: DebugNightmareClock,
  consoleWorld?: DebugConsoleWorld,
  setLightningMode?: DebugSetLightningMode,
): Promise<DebugCommandResult> {
  const commands = splitCommands(command)?.map(parseCommand);
  if (!commands?.length || commands.some(entry => entry === undefined)) {
    return {
      ok: false,
      message:
        '无效命令：请使用 c_give("item_id", count)、c_spawn("prefab_id")、c_gonext("prefab_id")、c_setsanity(percent)、c_lightning()、c_select()、c_dump()、c_save()、ThePlayer.Transform:SetPosition(x, y, z)、TheWorld:PushEvent("ms_setnightmarephase", "wild")、TheWorld:PushEvent("ms_nextnightmarephase") 或 TheWorld:PushEvent("ms_setlightningmode", "always")；多条命令用分号分隔',
    };
  }

  const messages: string[] = [];
  for (const entry of commands) {
    const result = await executeSingleCommand(
      entry!,
      inventory,
      spawnPrefab,
      saveGame,
      setSanity,
      sendLightning,
      teleportPlayer,
      findNextEntity,
      nightmareclock,
      consoleWorld,
      setLightningMode,
    );
    messages.push(result.message);
    if (!result.ok) {
      return { ok: false, message: messages.join('\n') };
    }
  }
  return { ok: true, message: messages.join('\n') };
}

function splitCommands(input: string): string[] | undefined {
  const commands: string[] = [];
  let quote: string | undefined;
  let start = 0;
  for (let index = 0; index < input.length; index++) {
    const character = input[index];
    if (quote) {
      if (character === quote) {
        quote = undefined;
      }
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === ';') {
      const command = input.slice(start, index).trim();
      if (!command) {
        return undefined;
      }
      commands.push(command);
      start = index + 1;
    }
  }
  if (quote) {
    return undefined;
  }
  const last = input.slice(start).trim();
  if (last) {
    commands.push(last);
  }
  return commands;
}

function parseCommand(command: string): ParsedCommand | undefined {
  const teleport = TELEPORT_COMMAND.exec(command);
  if (teleport) {
    const x = Number(teleport[1]),
      z = Number(teleport[3]);
    return Number.isFinite(x) && Number.isFinite(z) ? { type: 'teleport', x, z } : undefined;
  }
  const lightningMode = LIGHTNING_MODE_COMMAND.exec(command);
  if (lightningMode) {
    return { type: 'lightningmode', mode: lightningMode[3] as LightningMode };
  }
  const nightmare = NIGHTMARE_COMMAND.exec(command);
  if (nightmare) {
    return { type: 'nightmare', phase: nightmare[3] as NightmarePhase | undefined };
  }
  const sanity = SANITY_COMMAND.exec(command);
  if (sanity) {
    return { type: 'sanity', percent: Number(sanity[1]) };
  }
  if (SAVE_COMMAND.test(command)) {
    return { type: 'save' };
  }
  if (LIGHTNING_COMMAND.test(command)) {
    return { type: 'lightning' };
  }
  if (SELECT_COMMAND.test(command)) {
    return { type: 'select' };
  }
  if (DUMP_COMMAND.test(command)) {
    return { type: 'dump' };
  }
  const give = parseGiveCommand(command);
  if (give) {
    return { type: 'give', give };
  }
  const gonext = GONEXT_COMMAND.exec(command);
  if (gonext) {
    return { type: 'gonext', prefabId: gonext[2].toLowerCase() };
  }
  const prefabId = parseSpawnCommand(command);
  if (prefabId) {
    return { type: 'spawn', prefabId };
  }
  return undefined;
}

async function executeSingleCommand(
  command: ParsedCommand,
  inventory: InventoryStore,
  spawnPrefab?: DebugSpawnPrefab,
  saveGame?: DebugSaveGame,
  setSanity?: (percent: number) => void,
  sendLightning?: DebugSendLightning,
  teleportPlayer?: DebugTeleportPlayer,
  findNextEntity?: DebugFindNextEntity,
  nightmareclock?: DebugNightmareClock,
  consoleWorld?: DebugConsoleWorld,
  setLightningMode?: DebugSetLightningMode,
): Promise<DebugCommandResult> {
  if (command.type === 'lightningmode') {
    if (!setLightningMode) {
      return { ok: false, message: '当前无法设置闪电模式' };
    }
    setLightningMode(command.mode);
    return { ok: true, message: `已设置闪电模式为 ${command.mode}` };
  }
  if (command.type === 'nightmare') {
    if (!nightmareclock) {
      return { ok: false, message: '当前世界没有梦魇循环（只有洞穴有）' };
    }
    if (command.phase === undefined) {
      nightmareclock.NextPhase();
      return { ok: true, message: '已进入下一个梦魇阶段' };
    }
    nightmareclock.SetPhase(command.phase);
    return { ok: true, message: `已设置梦魇阶段为 ${command.phase}` };
  }
  if (command.type === 'select') {
    if (!consoleWorld) {
      return { ok: false, message: '当前无法选中场景对象' };
    }
    // consolecommands.lua 303-310: with nothing under the mouse, the selection is cleared.
    const inst = consoleWorld.ConsoleWorldEntityUnderMouse();
    SetDebugEntity(inst);
    return { ok: true, message: inst ? `已选中 ${tostring(inst)}` : '鼠标下没有场景对象，已取消选中' };
  }
  if (command.type === 'dump') {
    if (!consoleWorld) {
      return { ok: false, message: '当前无法输出场景对象' };
    }
    // consolecommands.lua 975-981. The Lua goes on to index nil when there is no entity.
    const ent = GetDebugEntity() ?? consoleWorld.ConsoleWorldEntityUnderMouse();
    if (!ent) {
      return { ok: false, message: '没有选中场景对象，鼠标下也没有' };
    }
    DumpEntity(ent, line => consoleWorld.print(line));
    return { ok: true, message: `已输出 ${tostring(ent)}` };
  }
  if (command.type === 'gonext') {
    if (!findNextEntity || !teleportPlayer) {
      return { ok: false, message: '当前无法查找场景对象' };
    }
    const found = findNextEntity(command.prefabId);
    if (!found) {
      return { ok: false, message: `未找到场景对象：${command.prefabId}` };
    }
    await teleportPlayer(found.x, found.z);
    return { ok: true, message: `已传送到 ${command.prefabId}` };
  }
  if (command.type === 'teleport') {
    if (!teleportPlayer) {
      return { ok: false, message: '当前无法传送玩家' };
    }
    await teleportPlayer(command.x, command.z);
    return { ok: true, message: `已传送玩家到 (${command.x}, ${command.z})` };
  }
  if (command.type === 'sanity') {
    const { percent } = command;
    if (!Number.isFinite(percent) || percent < 0 || percent > 1) {
      return { ok: false, message: '理智比例必须是 0 到 1 的数字' };
    }
    if (!setSanity) {
      return { ok: false, message: '当前无法设置理智' };
    }
    setSanity(percent);
    return { ok: true, message: `已设置理智为 ${percent * 100}%` };
  }
  if (command.type === 'lightning') {
    if (!sendLightning) {
      return { ok: false, message: '当前无法触发闪电' };
    }
    await sendLightning();
    return { ok: true, message: '已在玩家位置触发闪电' };
  }
  if (command.type === 'save') {
    if (!saveGame) {
      return { ok: false, message: '当前无法保存游戏' };
    }
    try {
      await saveGame();
      return { ok: true, message: '已下载存档 Cluster_1.zip' };
    } catch (error: unknown) {
      return { ok: false, message: `保存失败：${error instanceof Error ? error.message : String(error)}` };
    }
  }
  if (command.type === 'give') {
    return executeGive(command.give, inventory);
  }

  const { prefabId } = command;
  try {
    if (!spawnPrefab || !(await spawnPrefab(prefabId))) {
      return { ok: false, message: `未知场景对象：${prefabId}` };
    }
  } catch (error: unknown) {
    return { ok: false, message: `生成失败：${error instanceof Error ? error.message : String(error)}` };
  }
  return { ok: true, message: `已生成 ${prefabId}` };
}

function executeGive(give: GiveCommand, inventory: InventoryStore): DebugCommandResult {
  // SpawnPrefab of a prefab whose inst is a `blueprint`, then inventory:GiveItem.
  if (SPECIFIC_BLUEPRINT_IDS.includes(give.itemId)) {
    for (let i = 0; i < give.count; i++) {
      const inst = inventory.entities.create({ itemId: give.itemId, count: 1 });
      if (!inventory.GiveItem(inst)) {
        inst.remove();
        return { ok: false, message: '物品栏空间不足' };
      }
    }
    return { ok: true, message: `已添加 ${give.count} 个 ${give.itemId}` };
  }
  try {
    inventory.getItemSpec(give.itemId);
  } catch {
    return { ok: false, message: `未知物品：${give.itemId}` };
  }

  // consolecommands.lua c_give: inventory:GiveItem refuses a placed structure, which has no inventoryitem.
  if (isPlacedRecipeProduct(give.itemId)) {
    return { ok: false, message: `不是物品：${give.itemId}` };
  }
  if (!inventory.add(give.itemId, give.count)) {
    return { ok: false, message: '物品栏空间不足' };
  }
  return { ok: true, message: `已添加 ${give.count} 个 ${give.itemId}` };
}

function parseGiveCommand(command: string): GiveCommand | undefined {
  const match = GIVE_COMMAND.exec(command);
  if (!match) {
    return undefined;
  }
  const count = match[3] === undefined ? 1 : Number(match[3]);
  if (!Number.isSafeInteger(count) || count <= 0) {
    return undefined;
  }
  return { itemId: match[2], count };
}

function parseSpawnCommand(command: string): string | undefined {
  return SPAWN_COMMAND.exec(command)?.[2];
}
