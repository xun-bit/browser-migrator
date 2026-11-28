import { BrowserId, BrowserInfo } from '../../shared/types';
import { ChromeAdapter } from './chrome';
import { EdgeAdapter } from './edge';
import { ArcAdapter, BraveAdapter, FirefoxAdapter } from './stubs';
import { BrowserAdapter } from './types';

export class BrowserRegistry {
  private readonly adapters = new Map<BrowserId, BrowserAdapter>();

  constructor(adapters?: BrowserAdapter[]) {
    const list = adapters ?? [
      new EdgeAdapter(),
      new ChromeAdapter(),
      new BraveAdapter(),
      new ArcAdapter(),
      new FirefoxAdapter(),
    ];
    for (const adapter of list) {
      this.adapters.set(adapter.id, adapter);
    }
  }

  register(adapter: BrowserAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  get(id: BrowserId): BrowserAdapter {
    const adapter = this.adapters.get(id);
    if (!adapter) {
      throw new Error(`Unknown browser adapter: ${id}`);
    }
    return adapter;
  }

  listAdapters(): BrowserAdapter[] {
    return Array.from(this.adapters.values());
  }

  async inspectAll(): Promise<BrowserInfo[]> {
    return Promise.all(this.listAdapters().map((a) => a.inspect()));
  }
}
