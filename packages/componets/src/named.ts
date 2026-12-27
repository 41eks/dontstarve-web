// components/named.lua, persistent names drawn from a prefab's possiblenames.
export class Named {
  name?: string;
  private readonly possiblenames: readonly string[];
  constructor(_inst: unknown, possiblenames: readonly string[]) {
    this.possiblenames = possiblenames;
  }
  PickNewName() {
    this.SetName(this.possiblenames[Math.floor(Math.random() * this.possiblenames.length)]);
  }
  SetName(name: string) {
    this.name = name;
  }
  OnSave() {
    return this.name ? { name: this.name } : undefined;
  }
  OnLoad(data: { name: string }) {
    this.SetName(data.name);
  }
}
