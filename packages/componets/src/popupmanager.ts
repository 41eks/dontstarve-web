/** What popupmanager.lua reaches on the player: its HUD's popup screens, and the event a closed popup pushes. */
export interface PopupInst {
  readonly HUD?: {
    OpenWardrobeScreen?(target?: object): boolean;
    CloseWardrobeScreen?(): void;
  };
  PushEvent(name: 'ms_closepopup', data: PopupCloseData): void;
}

export interface PopupCloseData {
  readonly popup: PopupManagerWidget;
  readonly args: readonly (string | undefined)[];
}

/**
 * popupmanager.lua `PopupManagerWidget`. The game is always the master sim, so the RPCs, validaterpcfn and the messages
 * between server and client are not ported.
 */
export class PopupManagerWidget {
  /** Shows or hides the popup on the player's HUD. */
  readonly fn: (inst: PopupInst, show: boolean, target?: object) => void;

  constructor(fn: (inst: PopupInst, show: boolean, target?: object) => void) {
    this.fn = fn;
  }

  /** The popup is done with `args`, or dismissed without any. */
  Close(inst: PopupInst, ...args: readonly (string | undefined)[]): void {
    inst.PushEvent('ms_closepopup', { popup: this, args });
  }
}

/** popupmanager.lua POPUPS; only the wardrobe's is ported. */
export const POPUPS = {
  // Lua 109-118
  WARDROBE: new PopupManagerWidget((inst, show, target) => {
    if (inst.HUD) {
      if (!show) {
        inst.HUD.CloseWardrobeScreen?.();
      } else if (!inst.HUD.OpenWardrobeScreen?.(target)) {
        POPUPS.WARDROBE.Close(inst);
      }
    }
  }),
};

declare module './entityEvents' {
  interface EntityEventData {
    /** popupmanager.lua Close: a popup of the player closed, with what it chose. */
    ms_closepopup: PopupCloseData;
  }
}
