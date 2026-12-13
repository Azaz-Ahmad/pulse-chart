export class Disposables {
  private cleanups: Array<() => void> = [];
  public add(cleanup: () => void): void { this.cleanups.push(cleanup); }
  public addEvent(target: EventTarget, type: string, listener: EventListener): void { target.addEventListener(type, listener); this.add(() => target.removeEventListener(type, listener)); }
  public addAnimationFrame(id: number, cancel: (id: number) => void): void { this.add(() => cancel(id)); }
  public clear(): void { for (const cleanup of this.cleanups.splice(0)) cleanup(); }
  public count(): number { return this.cleanups.length; }
}
