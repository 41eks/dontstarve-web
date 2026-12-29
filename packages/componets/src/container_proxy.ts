import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createEffect, type GetWatchWorldContent, WorldContentKey } from '../../signals/src';
import { CanStayOpen, type ContainerInst, type ContainerOpener } from './container';

interface ProxyContainer {
  readonly inst: ContainerInst;
  CanOpen(): boolean;
  IsOpenedBy(doer: object): boolean;
  Open(doer?: ContainerOpener): void;
  Close(doer?: ContainerOpener): void;
}

declare module './entityEvents' {
  interface EntityEventData {
    onopenother: { doer: ContainerOpener; other: ContainerInst } | undefined;
    oncloseother: { doer: ContainerOpener; other: ContainerInst } | undefined;
  }
}

/** container_proxy.lua: the master owns the slots; each proxy owns its openers and callbacks. */
export class ContainerProxy<Master extends ProxyContainer> {
  canbeopened = false;
  private master?: Master;
  private onopenfn?: (inst: ContainerInst, doer?: ContainerOpener) => void;
  private onclosefn?: (inst: ContainerInst, doer?: ContainerOpener) => void;
  private readonly openers = new Set<ContainerOpener>();
  private readonly inst: ContainerInst;
  private readonly watch?: GetWatchWorldContent;
  /** constants.lua CONTAINER_AUTOCLOSE_DISTANCE, in world units. */
  private readonly autoCloseDistance: number;
  private readonly masterListeners: (() => void)[] = [];
  private stopPositions?: () => void;

  constructor(inst: ContainerInst, watch?: GetWatchWorldContent, autoCloseDistance = dstUnitsToWorld(3)) {
    this.inst = inst;
    this.watch = watch;
    this.autoCloseDistance = autoCloseDistance;
  }

  SetMaster(master?: Master): void {
    if (this.master === master) {
      return;
    }
    this.Close();
    for (const stop of this.masterListeners.splice(0)) {
      stop();
    }
    this.master = master;
    if (master?.inst.ListenForEvent) {
      this.masterListeners.push(
        master.inst.ListenForEvent('onopenother', (_, data) => {
          if (data && data.other !== this.inst) {
            this.Close(data.doer);
          }
        }),
      );
      this.masterListeners.push(
        master.inst.ListenForEvent('onclose', (_, data) => {
          if (data && typeof data === 'object' && 'doer' in data && data.doer && typeof data.doer === 'object') {
            this.OnClose(data.doer);
          }
        }),
      );
    }
  }

  GetMaster(): Master | undefined {
    return this.master;
  }

  SetCanBeOpened(canbeopened: boolean): void {
    this.canbeopened = canbeopened;
  }

  SetOnOpenFn(fn: typeof this.onopenfn): void {
    this.onopenfn = fn;
  }

  SetOnCloseFn(fn: typeof this.onclosefn): void {
    this.onclosefn = fn;
  }

  CanOpen(): boolean {
    return this.master?.CanOpen() ?? false;
  }

  IsOpenedBy(doer: ContainerOpener): boolean {
    return this.openers.has(doer);
  }

  Open(doer?: ContainerOpener): void {
    const master = this.master;
    if (!doer || !this.canbeopened || !master || this.IsOpenedBy(doer)) {
      return;
    }
    master.inst.PushEvent('onopenother', { doer, other: this.inst });
    master.Open(doer);
    if (!master.IsOpenedBy(doer)) {
      return;
    }
    this.openers.add(doer);
    if (this.openers.size === 1) {
      this.watchOpeners();
      this.onopenfn?.(this.inst, doer);
    }
  }

  Close(doer?: ContainerOpener): void {
    for (const opener of doer ? [doer] : this.openers) {
      if (this.IsOpenedBy(opener)) {
        this.master?.Close(opener);
        if (this.IsOpenedBy(opener)) {
          this.OnClose(opener);
        }
      }
    }
  }

  OnClose(doer: ContainerOpener): void {
    if (!this.openers.delete(doer)) {
      return;
    }
    this.master?.inst.PushEvent('oncloseother', { doer, other: this.inst });
    if (this.openers.size === 0) {
      this.stopPositions?.();
      this.stopPositions = undefined;
      this.onclosefn?.(this.inst, doer);
    }
  }

  private watchOpeners(): void {
    const positions = this.watch?.(WorldContentKey.PlayerPositions, stop => {
      this.stopPositions = stop;
    });
    if (positions) {
      createEffect(() => {
        positions.get();
        for (const opener of this.openers) {
          if (!CanStayOpen(this.inst, opener, this.autoCloseDistance)) {
            this.Close(opener);
          }
        }
      });
    }
  }

  OnRemoveEntity(): void {
    this.SetMaster();
  }
}
