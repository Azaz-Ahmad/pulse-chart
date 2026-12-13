export class Disposables {
  private cleanups: Array<() => void> = [];
  public add(cleanup: () => void): () => void { this.cleanups.push(cleanup); return () => { const index = this.cleanups.indexOf(cleanup); if (index >= 0) this.cleanups.splice(index, 1); }; }
  public addEvent(target: EventTarget, type: string, listener: EventListener, options?: AddEventListenerOptions): () => void { target.addEventListener(type, listener, options); return this.add(() => target.removeEventListener(type, listener, options)); }
  public addAnimationFrame(id: number, cancel: (id: number) => void): () => void { return this.add(() => cancel(id)); }
  public clear(): void { for (const cleanup of this.cleanups.splice(0)) cleanup(); }
  public count(): number { return this.cleanups.length; }
}
