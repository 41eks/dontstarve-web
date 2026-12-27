import { expect, it, vi } from 'vitest';

it('opens the side backpack with the Lua widget layout and standard inventory slot art', async () => {
  vi.stubGlobal(
    'HTMLElement',
    class extends EventTarget {
      attachShadow() {}
    },
  );
  try {
    const { DstChestPanelElement } = await import('../src/chest-panel');
    const { DstBackpackPanelElement } = await import('../src/backpack-panel');
    const openContainer = vi.spyOn(DstChestPanelElement.prototype, 'open');
    const panel = new DstBackpackPanelElement();

    panel.open({ containerId: 'item:backpack:test', slotCount: 8 });

    expect(openContainer).toHaveBeenCalledExactlyOnceWith({
      containerId: 'item:backpack:test',
      slotCount: 8,
      title: '背包',
      panelArchive: 'ui_backpack_2x4.zip',
      columns: 2,
      hudPosition: { x: -5, y: -80 },
      slotGrid: { x: -162, y: 114, columnSpacing: 75, rowSpacing: 75 },
      slotBackground: { atlas: 'images/hud.xml', asset: 'inv_slot.tex' },
    });
    expect(panel.slotContainer?.slots.map(slot => slot.address.slotKey)).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
    ]);
    openContainer.mockClear();
    panel.open({ prefab: 'krampus_sack', containerId: 'item:backpack:sack', slotCount: 14 });
    expect(openContainer).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        panelArchive: 'ui_krampusbag_2x8.zip',
        columns: 2,
        hudPosition: { x: -5, y: -130 },
        slotGrid: { x: -162, y: 240, columnSpacing: 75, rowSpacing: 75 },
      }),
    );
    expect(panel.slotContainer?.getSlot('13').address).toEqual({
      containerId: 'item:backpack:sack',
      slotKey: '13',
    });
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
