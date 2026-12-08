import { AsyncLocalStorage } from 'node:async_hooks';
import type { SpanContext } from './types.js';

export class SpanContextStore {
  private readonly storage = new AsyncLocalStorage<SpanContext>();

  getCurrent(): SpanContext | undefined {
    return this.storage.getStore();
  }

  runWith<T>(context: SpanContext, fn: () => T): T {
    return this.storage.run(context, fn);
  }
}
