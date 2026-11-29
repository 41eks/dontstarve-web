import { DstChestPanelElement, type OpenChestOptions } from './chest-panel';

export class DstBackpackPanelElement extends DstChestPanelElement {
  override open(options: OpenChestOptions): void {
    // containers.lua params.backpack.widget
    super.open({
      title: '背包',
      panelArchive: 'ui_backpack_2x4.zip',
      columns: 2,
      hudPosition: { x: -5, y: -80 },
      slotGrid: { x: -162, y: 114, columnSpacing: 75, rowSpacing: 75 },
      slotBackground: { atlas: 'images/hud.xml', asset: 'inv_slot.tex' },
      ...options,
    });
  }

  protected override get panelModifierClass(): string {
    return 'backpack-panel';
  }
}
