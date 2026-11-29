import { createRenderEffect } from '@dontstarve-web/signals';
import { DstChestPanelElement } from './chest-panel';
import type { SlotContainerKind } from './slot/slot-container';

export interface ContainerButtonRequestDetail {
  containerId: string;
}

/**
 * A container whose widget has a button (containers.lua widget.buttoninfo): the cook pot's 烹饪 and the dragonfly
 * furnace's 摧毁. The button's text and validfn come from the open container's definition.
 */
export class DstCookPotPanelElement extends DstChestPanelElement {
  private stopButtonEffect?: () => void;

  protected override get containerKind(): SlotContainerKind {
    return 'cookpot';
  }
  protected override get defaultPanelArchive(): string {
    return 'ui_cookpot_1x4.zip';
  }
  protected override get defaultColumns(): number {
    return 1;
  }
  protected override get backgroundAsset(): string {
    return 'preparedfood_slot.tex';
  }
  protected override get backgroundAtlas(): string {
    return 'images/hud2.xml';
  }
  protected override get anchorPlacement(): 'beside' {
    return 'beside';
  }
  protected override get panelModifierClass(): string {
    return 'cook-pot-panel';
  }
  protected override get showCloseButton(): boolean {
    return this.buttonInfo?.action === 'INCINERATE';
  }

  override close(): void {
    this.disposeButtonEffect();
    super.close();
  }

  override disconnectedCallback(): void {
    this.disposeButtonEffect();
    super.disconnectedCallback();
  }

  protected override buildPanel(panel: HTMLElement): void {
    const button = document.createElement('button');
    button.className = 'cook-pot-panel__cook';
    button.type = 'button';
    button.addEventListener('click', () => {
      const container = this.slotContainer;
      if (button.disabled || !container) {
        return;
      }
      this.dispatchEvent(
        new CustomEvent<ContainerButtonRequestDetail>('game:container-button', {
          bubbles: true,
          composed: true,
          detail: { containerId: container.id },
        }),
      );
    });
    panel.append(button);
  }

  protected override render(): void {
    this.disposeButtonEffect();
    super.render();

    const button = this.shadowRoot!.querySelector<HTMLButtonElement>('.cook-pot-panel__cook')!;
    const info = this.buttonInfo;
    const container = this.slotContainer;
    button.hidden = !info || !container;
    button.disabled = true;
    if (!info || !container) {
      return;
    }

    button.textContent = info.text;
    button.style.setProperty('--container-button-y', String(-info.y));
    const { slots } = container;
    this.stopButtonEffect = createRenderEffect(() => {
      // buttoninfo.validfn: the cooker's container:IsFull(), the furnace's not container:IsEmpty().
      button.disabled =
        info.validfn === 'full'
          ? !slots.every(slot => slot.item.get() !== null)
          : !slots.some(slot => slot.item.get() !== null);
    });
  }

  private disposeButtonEffect(): void {
    this.stopButtonEffect?.();
    this.stopButtonEffect = undefined;
  }
}
