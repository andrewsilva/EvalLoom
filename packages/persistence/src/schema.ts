import type {
  CaptureMode,
  JsonObject,
  JsonValue,
  SideEffectHint,
  SpanError,
  SpanKind,
  SpanStatus,
  TraceStatus,
} from '@evalloom/contracts';
import {
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const projectsTable = pgTable(
  'projects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description'),
    captureMode: text('capture_mode').$type<CaptureMode>().notNull().default('redacted'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('projects_slug_uq').on(table.slug)]
);

export const apiKeysTable = pgTable(
  'api_keys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('api_keys_key_hash_uq').on(table.keyHash),
    index('api_keys_project_id_idx').on(table.projectId),
  ]
);

export const agentsTable = pgTable(
  'agents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    version: text('version').notNull().default('0.1.0'),
    description: text('description'),
    framework: text('framework').notNull().default('custom'),
    defaultModel: text('default_model'),
    environment: text('environment').notNull().default('development'),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    metadata: jsonb('metadata').$type<JsonObject>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('agents_project_name_version_uq').on(table.projectId, table.name, table.version),
    index('agents_project_id_idx').on(table.projectId),
  ]
);

export const tracesTable = pgTable(
  'traces',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id').references(() => agentsTable.id, { onDelete: 'set null' }),
    externalTraceId: text('external_trace_id').notNull(),
    name: text('name').notNull(),
    status: text('status').$type<TraceStatus>().notNull().default('ok'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    durationMs: integer('duration_ms').notNull().default(0),
    totalInputTokens: integer('total_input_tokens').notNull().default(0),
    totalOutputTokens: integer('total_output_tokens').notNull().default(0),
    totalCachedInputTokens: integer('total_cached_input_tokens').notNull().default(0),
    estimatedCostUsd: doublePrecision('estimated_cost_usd').notNull().default(0),
    spanCount: integer('span_count').notNull().default(0),
    errorMessage: text('error_message'),
    metadata: jsonb('metadata').$type<JsonObject>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('traces_project_external_id_uq').on(table.projectId, table.externalTraceId),
    index('traces_project_started_at_idx').on(table.projectId, table.startedAt),
    index('traces_project_status_idx').on(table.projectId, table.status, table.startedAt),
    index('traces_project_agent_idx').on(table.projectId, table.agentId, table.startedAt),
  ]
);

export const spansTable = pgTable(
  'spans',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    traceId: uuid('trace_id')
      .notNull()
      .references(() => tracesTable.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    externalSpanId: text('external_span_id').notNull(),
    parentSpanId: text('parent_span_id'),
    name: text('name').notNull(),
    kind: text('kind').$type<SpanKind>().notNull().default('custom'),
    status: text('status').$type<SpanStatus>().notNull().default('ok'),
    provider: text('provider'),
    model: text('model'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }).notNull(),
    durationMs: integer('duration_ms').notNull().default(0),
    retryCount: integer('retry_count').notNull().default(0),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    cachedInputTokens: integer('cached_input_tokens').notNull().default(0),
    estimatedCostUsd: doublePrecision('estimated_cost_usd').notNull().default(0),
    pricingVersion: text('pricing_version'),
    sideEffectHint: text('side_effect_hint').$type<SideEffectHint>(),
    attributes: jsonb('attributes').$type<JsonObject>().notNull().default({}),
    inputPayload: jsonb('input_payload').$type<JsonValue | null>(),
    outputPayload: jsonb('output_payload').$type<JsonValue | null>(),
    errorDetails: jsonb('error_details').$type<SpanError | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('spans_trace_external_id_uq').on(table.traceId, table.externalSpanId),
    index('spans_trace_started_at_idx').on(table.traceId, table.startedAt),
    index('spans_project_kind_idx').on(table.projectId, table.kind, table.startedAt),
    index('spans_project_provider_model_idx').on(table.projectId, table.provider, table.model),
  ]
);

export const schema = {
  projectsTable,
  apiKeysTable,
  agentsTable,
  tracesTable,
  spansTable,
};
