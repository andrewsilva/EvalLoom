import crypto from 'node:crypto';
import {
  EVALLOOM_JOBS_QUEUE,
  type AsyncJobPayload,
  type AsyncJobResult,
  type AsyncJobState,
  type AsyncJobStatus,
} from '@evalloom/contracts';
import type { EvaluationService, ExperimentService } from '@evalloom/core';
import { Queue, type ConnectionOptions } from 'bullmq';

export interface AsyncJobQueue {
  enqueue(payload: AsyncJobPayload): Promise<AsyncJobState>;
  getJobState(projectId: string, jobId: string): Promise<AsyncJobState | null>;
  close(): Promise<void>;
}

function parseRedisConnection(redisUrl: string): ConnectionOptions {
  const parsed = new URL(redisUrl);
  const dbSegment = parsed.pathname.replace(/^\//, '');
  const db = dbSegment.length > 0 ? Number(dbSegment) : 0;

  return {
    host: parsed.hostname || '127.0.0.1',
    port: parsed.port ? Number(parsed.port) : 6379,
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(Number.isInteger(db) && db > 0 ? { db } : {}),
    ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  };
}

function mapBullState(state: string): AsyncJobStatus {
  switch (state) {
    case 'active':
      return 'active';
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    default:
      return 'queued';
  }
}

export class BullMqJobQueue implements AsyncJobQueue {
  private readonly queue: Queue<AsyncJobPayload, AsyncJobResult>;

  constructor(redisUrl: string) {
    this.queue = new Queue<AsyncJobPayload, AsyncJobResult>(EVALLOOM_JOBS_QUEUE, {
      connection: parseRedisConnection(redisUrl),
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 1000,
        },
        removeOnComplete: { count: 500 },
        removeOnFail: { count: 500 },
      },
    });
  }

  async enqueue(payload: AsyncJobPayload): Promise<AsyncJobState> {
    const job = await this.queue.add(payload.type, payload);
    return {
      jobId: String(job.id ?? crypto.randomUUID()),
      type: payload.type,
      status: 'queued',
      projectId: payload.projectId,
      createdAt: new Date(job.timestamp).toISOString(),
      finishedAt: null,
      resultId: null,
      summary: null,
      errorMessage: null,
      attemptsMade: 0,
    };
  }

  async getJobState(projectId: string, jobId: string): Promise<AsyncJobState | null> {
    const job = await this.queue.getJob(jobId);
    if (!job || job.data.projectId !== projectId) {
      return null;
    }

    const rawState = await job.getState();
    const returnValue = job.returnvalue as AsyncJobResult | undefined;

    return {
      jobId: String(job.id ?? jobId),
      type: job.data.type,
      status: mapBullState(rawState),
      projectId: job.data.projectId,
      createdAt: new Date(job.timestamp).toISOString(),
      finishedAt: job.finishedOn ? new Date(job.finishedOn).toISOString() : null,
      resultId: returnValue?.resultId ?? null,
      summary: returnValue?.summary ?? null,
      errorMessage: job.failedReason ?? null,
      attemptsMade: job.attemptsMade,
    };
  }

  async close(): Promise<void> {
    await this.queue.close();
  }
}

export class InMemoryJobQueue implements AsyncJobQueue {
  private readonly states = new Map<string, AsyncJobState>();

  constructor(
    private readonly deps: {
      evaluationService: EvaluationService;
      experimentService: ExperimentService;
    }
  ) {}

  async enqueue(payload: AsyncJobPayload): Promise<AsyncJobState> {
    const jobId = crypto.randomUUID();
    const state: AsyncJobState = {
      jobId,
      type: payload.type,
      status: 'queued',
      projectId: payload.projectId,
      createdAt: new Date().toISOString(),
      finishedAt: null,
      resultId: null,
      summary: null,
      errorMessage: null,
      attemptsMade: 0,
    };

    this.states.set(jobId, state);

    setImmediate(() => {
      void this.executeJob(jobId, payload);
    });

    return state;
  }

  async getJobState(projectId: string, jobId: string): Promise<AsyncJobState | null> {
    const state = this.states.get(jobId);
    if (!state || state.projectId !== projectId) {
      return null;
    }
    return { ...state };
  }

  async close(): Promise<void> {
    // No external sockets to tear down.
  }

  private async executeJob(jobId: string, payload: AsyncJobPayload): Promise<void> {
    const current = this.states.get(jobId);
    if (!current) {
      return;
    }

    this.states.set(jobId, {
      ...current,
      status: 'active',
      attemptsMade: current.attemptsMade + 1,
    });

    try {
      if (payload.type === 'run_experiment') {
        const detail = await this.deps.experimentService.runExperiment(
          payload.projectId,
          payload.input
        );
        this.states.set(jobId, {
          ...current,
          status: 'completed',
          attemptsMade: current.attemptsMade + 1,
          finishedAt: new Date().toISOString(),
          resultId: detail.id,
          summary: `Completed experiment "${detail.name}" across ${detail.variants.length} variant(s).`,
        });
      } else {
        const detail = await this.deps.evaluationService.runEvaluation(
          payload.projectId,
          payload.input
        );
        this.states.set(jobId, {
          ...current,
          status: 'completed',
          attemptsMade: current.attemptsMade + 1,
          finishedAt: new Date().toISOString(),
          resultId: detail.id,
          summary: `Completed evaluation "${detail.name}" (${(detail.passRate * 100).toFixed(1)}% pass rate).`,
        });
      }
    } catch (err) {
      this.states.set(jobId, {
        ...current,
        status: 'failed',
        attemptsMade: current.attemptsMade + 1,
        finishedAt: new Date().toISOString(),
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  }
}
