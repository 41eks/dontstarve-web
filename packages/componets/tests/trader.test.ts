import { expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import { Trader, type TradeItem } from '../src/trader';

const item: TradeItem = { prefab: 'twigs', hasTag: () => false };

function host() {
  const tags = new Set<string>();
  return {
    hasTag: (tag: string) => tags.has(tag),
    addTag: (tag: string) => tags.add(tag),
    removeTag: (tag: string) => tags.delete(tag),
    PushEvent: vi.fn(),
  };
}

it('checks mimics before the custom test and exempts held traders only from sleep and busy checks', () => {
  const inventoryitem = { owner: null as object | null };
  const health = { IsDead: vi.fn(() => false) };
  const sleeper = { IsAsleep: vi.fn(() => true) };
  const inst = {
    ...host(),
    components: { inventoryitem, health, sleeper },
    sg: { hasStateTag: (tag: string) => tag === 'busy' },
  };
  const trader = new Trader(inst);
  const mimic = { ...item, components: { itemmimic: {} } };
  const override = vi.fn(() => ({ ok: true }) as const);
  expect(trader.AbleToAccept(undefined)).toEqual({ ok: false });
  expect(trader.AbleToAccept(item)).toEqual({ ok: false, reason: 'SLEEPING' });
  sleeper.IsAsleep.mockReturnValue(false);
  expect(trader.AbleToAccept(item)).toEqual({ ok: false, reason: 'BUSY' });
  inventoryitem.owner = {};
  expect(trader.AbleToAccept(item)).toEqual({ ok: true });
  sleeper.IsAsleep.mockReturnValue(true);
  expect(trader.AbleToAccept(item)).toEqual({ ok: true });
  health.IsDead.mockReturnValue(true);
  expect(trader.AbleToAccept(item)).toEqual({ ok: false, reason: 'DEAD' });
  trader.SetAbleToAcceptTest(override);
  expect(trader.AbleToAccept(mimic)).toEqual({ ok: false, reason: 'ITEMMIMIC' });
  expect(override).not.toHaveBeenCalled();
  trader.acceptsmimics = true;
  expect(trader.AbleToAccept(mimic, undefined, 3)).toEqual({ ok: true });
  expect(override).toHaveBeenCalledWith(inst, mimic, undefined, 3);
  trader.Disable();
  expect(trader.GetDebugString()).toBe('false');
  expect(trader.AbleToAccept(mimic)).toEqual({ ok: false });
  expect(override).toHaveBeenCalledOnce();
});

it('uses the buffered target before remote interaction and clears both tags on removal', () => {
  const inst = host();
  const trader = new Trader(inst);
  const GetRemoteInteraction = vi.fn(() => ['GIVEALLTOPLAYER', inst] as const);
  const components = { playercontroller: { GetRemoteInteraction } };
  expect(
    trader.IsTryingToTradeWithMe({ components, getBufferedAction: () => ({ action: 'GIVE', target: host() }) }),
  ).toBe(false);
  expect(GetRemoteInteraction).not.toHaveBeenCalled();
  expect(trader.IsTryingToTradeWithMe({ components })).toBe(true);
  expect(trader.IsTryingToTradeWithMe({ getBufferedAction: () => ({ action: 'PICK', target: inst }) })).toBe(false);
  trader.acceptnontradable = true;
  expect(inst.hasTag('alltrader')).toBe(true);
  trader.OnRemoveFromEntity();
  expect(inst.hasTag('trader')).toBe(false);
  expect(inst.hasTag('alltrader')).toBe(false);
});

it('hands off the detached inst at the giver position before onaccept and the trade event', () => {
  const received = vi.fn(() => true);
  const inst = { ...host(), components: { inventory: { GiveItem: received } } };
  const trader = new Trader(inst);
  const detached = { ...item, remove: vi.fn(() => true) };
  const position = new Vector3(1, 2, 3);
  const RemoveItem = vi.fn(() => detached);
  const giver = { getPosition: () => position, components: { inventory: { RemoveItem } } };
  const accept = vi.fn(),
    wants = vi.fn(() => true);
  trader.deleteitemonaccept = false;
  trader.SetAcceptTest(wants);
  trader.SetOnAccept(accept);
  expect(trader.AcceptGift(giver, item)).toBe(true);
  expect(wants).toHaveBeenCalledWith(inst, item, giver, undefined);
  expect(RemoveItem).toHaveBeenCalledWith(item, 1);
  expect(detached.remove).not.toHaveBeenCalled();
  expect(received).toHaveBeenCalledWith(detached, position);
  expect(accept).toHaveBeenCalledWith(inst, giver, detached, 1);
  expect(inst.PushEvent).toHaveBeenCalledWith('trade', { giver, item: detached });
  expect(received).toHaveBeenCalledBefore(accept);
  expect(accept).toHaveBeenCalledBefore(inst.PushEvent);
});

it('accepts an unowned gift without a giver and rejects a second attempt on the removed item', () => {
  const inst = host();
  const trader = new Trader(inst);
  const gift = {
    ...item,
    isRemoved: false,
    remove() {
      this.isRemoved = true;
      return true;
    },
  };
  const accept = vi.fn(() => expect(gift.isRemoved).toBe(true));
  trader.SetOnAccept(accept);
  expect(trader.AcceptGift(undefined, gift, 1)).toBe(true);
  expect(trader.AcceptGift(undefined, gift, 1)).toBe(false);
  expect(accept).toHaveBeenCalledExactlyOnceWith(inst, undefined, gift, 1);
  expect(inst.PushEvent).toHaveBeenCalledOnce();
});
