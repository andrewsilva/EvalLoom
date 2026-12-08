CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS "projects" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "slug" text NOT NULL,
  "description" text,
  "capture_mode" text DEFAULT 'redacted' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "projects_slug_uq" ON "projects" ("slug");

CREATE TABLE IF NOT EXISTS "api_keys" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "key_prefix" text NOT NULL,
  "key_hash" text NOT NULL,
  "last_used_at" timestamp with time zone,
  "revoked_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "api_keys_key_hash_uq" ON "api_keys" ("key_hash");
CREATE INDEX IF NOT EXISTS "api_keys_project_id_idx" ON "api_keys" ("project_id");

CREATE TABLE IF NOT EXISTS "agents" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "version" text DEFAULT '0.1.0' NOT NULL,
  "description" text,
  "framework" text DEFAULT 'custom' NOT NULL,
  "default_model" text,
  "environment" text DEFAULT 'development' NOT NULL,
  "tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "agents_project_name_version_uq" ON "agents" ("project_id", "name", "version");
CREATE INDEX IF NOT EXISTS "agents_project_id_idx" ON "agents" ("project_id");

CREATE TABLE IF NOT EXISTS "traces" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "agent_id" uuid REFERENCES "agents"("id") ON DELETE SET NULL,
  "external_trace_id" text NOT NULL,
  "name" text NOT NULL,
  "status" text DEFAULT 'ok' NOT NULL,
  "started_at" timestamp with time zone NOT NULL,
  "ended_at" timestamp with time zone,
  "duration_ms" integer DEFAULT 0 NOT NULL,
  "total_input_tokens" integer DEFAULT 0 NOT NULL,
  "total_output_tokens" integer DEFAULT 0 NOT NULL,
  "total_cached_input_tokens" integer DEFAULT 0 NOT NULL,
  "estimated_cost_usd" double precision DEFAULT 0 NOT NULL,
  "span_count" integer DEFAULT 0 NOT NULL,
  "error_message" text,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "traces_project_external_id_uq" ON "traces" ("project_id", "external_trace_id");
CREATE INDEX IF NOT EXISTS "traces_project_started_at_idx" ON "traces" ("project_id", "started_at");
CREATE INDEX IF NOT EXISTS "traces_project_status_idx" ON "traces" ("project_id", "status", "started_at");
CREATE INDEX IF NOT EXISTS "traces_project_agent_idx" ON "traces" ("project_id", "agent_id", "started_at");

CREATE TABLE IF NOT EXISTS "spans" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "trace_id" uuid NOT NULL REFERENCES "traces"("id") ON DELETE CASCADE,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "external_span_id" text NOT NULL,
  "parent_span_id" text,
  "name" text NOT NULL,
  "kind" text DEFAULT 'custom' NOT NULL,
  "status" text DEFAULT 'ok' NOT NULL,
  "provider" text,
  "model" text,
  "started_at" timestamp with time zone NOT NULL,
  "ended_at" timestamp with time zone NOT NULL,
  "duration_ms" integer DEFAULT 0 NOT NULL,
  "retry_count" integer DEFAULT 0 NOT NULL,
  "input_tokens" integer DEFAULT 0 NOT NULL,
  "output_tokens" integer DEFAULT 0 NOT NULL,
  "cached_input_tokens" integer DEFAULT 0 NOT NULL,
  "estimated_cost_usd" double precision DEFAULT 0 NOT NULL,
  "pricing_version" text,
  "side_effect_hint" text,
  "attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "input_payload" jsonb,
  "output_payload" jsonb,
  "error_details" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "spans_trace_external_id_uq" ON "spans" ("trace_id", "external_span_id");
CREATE INDEX IF NOT EXISTS "spans_trace_started_at_idx" ON "spans" ("trace_id", "started_at");
CREATE INDEX IF NOT EXISTS "spans_project_kind_idx" ON "spans" ("project_id", "kind", "started_at");
CREATE INDEX IF NOT EXISTS "spans_project_provider_model_idx" ON "spans" ("project_id", "provider", "model");
