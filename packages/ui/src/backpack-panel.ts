import { DstChestPanelElement, type OpenChestOptions } from './chest-panel';

interface OpenBackpackOptions extends OpenChestOptions {
  prefab?: string;
}

export class DstBackpackPanelElement extends DstChestPanelElement {
  override open({ prefab, ...options }: OpenBackpackOptions): void {
    // containers.lua params.backpack / params.krampus_sack
    const widget =
      prefab === 'krampus_sack'
        ? {
            title: '坎普斯背包',
            panelArchive: 'ui_krampusbag_2x8.zip',
            hudPosition: { x: -5, y: -130 },
            slotGrid: { x: -162, y: 240, columnSpacing: 75, rowSpacing: 75 },
          }
        : {
            title: '背包',
            panelArchive: 'ui_backpack_2x4.zip',
            hudPosition: { x: -5, y: -80 },
            slotGrid: { x: -162, y: 114, columnSpacing: 75, rowSpacing: 75 },
          };
    super.open({
      ...widget,
      columns: 2,
      slotBackground: { atlas: 'images/hud.xml', asset: 'inv_slot.tex' },
      ...options,
    });
  }

  protected override get panelModifierClass(): string {
    return 'backpack-panel';
  }
}
