/** components/powerload.lua: how much power an entity draws from the generators of its circuit. */
export class PowerLoad {
  private load: number;
  private isidle: boolean;

  /** Lua 1-5. */
  constructor() {
    this.load = 1;
    this.isidle = false;
  }

  /** Lua 7-10. */
  SetLoad(_load: number, idle?: boolean): void {
    this.load = _load;
    this.isidle = idle === true;
  }

  /** Lua 12-14. */
  GetLoad(): number {
    return this.load;
  }

  /** Lua 16-18. */
  IsIdle(): boolean {
    return this.isidle;
  }
}
