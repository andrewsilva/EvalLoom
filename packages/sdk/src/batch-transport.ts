import type { IngestSpan } from '@evalloom/contracts';
import type { SdkErrorContext, SdkStats } from './types.js';

export interface BatchTransportOptions {
  endpoint: string;
  apiKey: string;
  maxQueueSize: number;
  batchSize: number;
  flushIntervalMs: number;
  requestTimeoutMs: number;
  maxRetries: number;
  retryBaseDelayMs: number;
  disabled: boolean;
  fetchImpl: typeof globalThis.fetch;
  onError?: (error: Error, context: SdkErrorContext) => void;
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref();
  });
}

export class BatchTransport {
  private readonly queue: IngestSpan[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private activeFlush: Promise<void> | null = null;
  private isShutdown = false;

  private enqueuedCount = 0;
  private flushedCount = 0;
  private droppedCount = 0;
  private failedBatchesCount = 0;

  constructor(private readonly options: BatchTransportOptions) {
    if (!options.disabled && options.flushIntervalMs > 0) {
      this.timer = setInterval(() => {
        void this.flush();
      }, options.flushIntervalMs);
      this.timer.unref();
    }
  }

  enqueue(span: IngestSpan): void {
    if (this.options.disabled || this.isShutdown || !this.options.apiKey) {
      return;
    }

    if (this.queue.length >= this.options.maxQueueSize) {
      const overflow = this.queue.length - this.options.maxQueueSize + 1;
      this.queue.splice(0, overflow);
      this.droppedCount += overflow;
      this.reportError(new Error(`Telemetry queue overflow: dropped ${overflow} oldest span(s)`), {
        operation: 'enqueue',
        droppedCount: overflow,
      });
    }

    this.queue.push(span);
    this.enqueuedCount += 1;

    if (this.queue.length >= this.options.batchSize) {
      void this.flush();
    }
  }

  async flush(): Promise<void> {
    if (this.options.disabled || !this.options.apiKey) {
      return;
    }

    if (this.activeFlush) {
      await this.activeFlush;
      if (this.queue.length === 0) {
        return;
      }
    }

    const run = this.drainQueue();
    this.activeFlush = run;
    try {
      await run;
    } finally {
      if (this.activeFlush === run) {
        this.activeFlush = null;
      }
    }
  }

  async shutdown(): Promise<void> {
    this.isShutdown = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.flush();
  }

  getStats(): SdkStats {
    return {
      enqueued: this.enqueuedCount,
      flushed: this.flushedCount,
      dropped: this.droppedCount,
      failedBatches: this.failedBatchesCount,
      queueSize: this.queue.length,
    };
  }

  private async drainQueue(): Promise<void> {
    while (this.queue.length > 0) {
      const batch = this.queue.splice(0, this.options.batchSize);
      const sent = await this.sendBatchWithRetry(batch);
      if (sent) {
        this.flushedCount += batch.length;
      } else {
        this.failedBatchesCount += 1;
        this.droppedCount += batch.length;
      }
    }
  }

  private async sendBatchWithRetry(batch: ReadonlyArray<IngestSpan>): Promise<boolean> {
    const url = `${this.options.endpoint.replace(/\/+$/, '')}/v1/ingest/batch`;
    const body = JSON.stringify({ spans: batch });

    for (let attempt = 0; attempt <= this.options.maxRetries; attempt += 1) {
      try {
        const response = await this.options.fetchImpl(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${this.options.apiKey}`,
          },
          body,
          signal: AbortSignal.timeout(this.options.requestTimeoutMs),
        });

        if (response.ok) {
          return true;
        }

        const retryable = isRetryableStatus(response.status);
        const error = new Error(`EvalLoom ingestion failed with HTTP ${response.status}`);

        if (!retryable || attempt === this.options.maxRetries) {
          this.reportError(error, {
            operation: 'flush',
            statusCode: response.status,
            attempt: attempt + 1,
          });
          return false;
        }
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        if (attempt === this.options.maxRetries) {
          this.reportError(error, {
            operation: 'flush',
            attempt: attempt + 1,
          });
          return false;
        }
      }

      const delayMs = this.options.retryBaseDelayMs * 2 ** attempt;
      await sleep(delayMs);
    }

    return false;
  }

  private reportError(error: Error, context: SdkErrorContext): void {
    if (!this.options.onError) {
      return;
    }
    try {
      this.options.onError(error, context);
    } catch {
      // Fail-open: never allow user-supplied error callback to throw into host app.
    }
  }
}
