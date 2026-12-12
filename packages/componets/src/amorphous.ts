import type { EventListening } from './entityEvents';

export interface AmorphousForm<Inst, Name extends string> {
  name: Name;
  itemtags: readonly string[];
  enterformfn(inst: Inst, instant: boolean): void;
  exitformfn?(inst: Inst, instant: boolean): void;
}

interface AmorphousInst extends Pick<EventListening, 'ListenForEvent'> {
  readonly components: {
    health?: { IsDead(): boolean };
    container?: {
      IsOpen(): boolean;
      FindItem(fn: (item: { hasTag(tag: string): boolean }) => boolean): object | undefined;
    };
  };
}

export interface AmorphousSaveData {
  form: string;
}

/** components/amorphous.lua. The form is selected before the prefab runs its visual transition. */
export class Amorphous<Inst extends AmorphousInst, Name extends string> {
  private readonly forms: AmorphousForm<Inst, Name>[] = [];
  private currentform?: AmorphousForm<Inst, Name>;
  private readonly stopClose: () => void;
  private itemListeners?: readonly (() => void)[];

  private readonly inst: Inst;
  private readonly populating: () => boolean;

  constructor(inst: Inst, populating: () => boolean) {
    this.inst = inst;
    this.populating = populating;
    this.stopClose = inst.ListenForEvent('onclose', () => this.CheckForMorph());
    if (!populating()) {
      this.LoadPostPass();
    }
  }

  AddForm(form: AmorphousForm<Inst, Name>): void {
    this.forms.push(form);
  }

  FindForm(name: string): AmorphousForm<Inst, Name> | undefined {
    return this.forms.find(form => form.name === name);
  }

  GetCurrentForm(): Name | undefined {
    return this.currentform?.name;
  }

  MorphToForm(form: AmorphousForm<Inst, Name>, instant: boolean): void {
    if (form !== this.currentform) {
      this.currentform?.exitformfn?.(this.inst, instant);
      this.currentform = form;
      form.enterformfn(this.inst, instant);
    }
  }

  CheckForMorph(): void {
    const fallback = this.forms.at(-1);
    const { container, health } = this.inst.components;
    if (!fallback || container?.IsOpen() || health?.IsDead()) {
      return;
    }
    const match =
      container &&
      this.forms.find(
        form => form !== fallback && form.itemtags.every(tag => container.FindItem(item => item.hasTag(tag))),
      );
    this.MorphToForm(match ?? fallback, false);
  }

  OnSave(): AmorphousSaveData | undefined {
    if (this.currentform && this.currentform !== this.forms.at(-1)) {
      return { form: this.currentform.name };
    }
    return undefined;
  }

  OnLoad(data: AmorphousSaveData): void {
    const form = this.FindForm(data.form);
    if (form) {
      this.MorphToForm(form, true);
    }
  }

  LoadPostPass(): void {
    if (!this.itemListeners) {
      this.itemListeners = [
        this.inst.ListenForEvent('itemget', () => this.CheckForMorph()),
        this.inst.ListenForEvent('itemlose', () => this.CheckForMorph()),
      ];
    }
    if (this.populating()) {
      this.CheckForMorph();
    }
  }

  OnRemoveFromEntity(): void {
    this.stopClose();
    this.itemListeners?.forEach(stop => stop());
  }
}
