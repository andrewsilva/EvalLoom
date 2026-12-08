CREATE TABLE IF NOT EXISTS "datasets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text,
  "version" text DEFAULT '1.0.0' NOT NULL,
  "tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "datasets_project_name_version_uq" ON "datasets" ("project_id", "name", "version");
CREATE INDEX IF NOT EXISTS "datasets_project_id_idx" ON "datasets" ("project_id");

CREATE TABLE IF NOT EXISTS "dataset_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "dataset_id" uuid NOT NULL REFERENCES "datasets"("id") ON DELETE CASCADE,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "input" jsonb NOT NULL,
  "expected_output" jsonb,
  "expected_tool_calls" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "context" jsonb,
  "scenario" text,
  "tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "source_trace_id" uuid REFERENCES "traces"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "dataset_items_dataset_id_idx" ON "dataset_items" ("dataset_id", "created_at");
CREATE INDEX IF NOT EXISTS "dataset_items_project_id_idx" ON "dataset_items" ("project_id");

CREATE TABLE IF NOT EXISTS "evaluation_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "dataset_id" uuid NOT NULL REFERENCES "datasets"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "status" text DEFAULT 'completed' NOT NULL,
  "agent_name" text,
  "agent_version" text,
  "provider" text,
  "model" text,
  "prompt_version" text,
  "is_baseline" boolean DEFAULT false NOT NULL,
  "total_items" integer DEFAULT 0 NOT NULL,
  "total_evaluations" integer DEFAULT 0 NOT NULL,
  "passed_evaluations" integer DEFAULT 0 NOT NULL,
  "pass_rate" double precision DEFAULT 0 NOT NULL,
  "avg_score" double precision DEFAULT 0 NOT NULL,
  "avg_duration_ms" double precision DEFAULT 0 NOT NULL,
  "total_estimated_cost_usd" double precision DEFAULT 0 NOT NULL,
  "evaluators" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "evaluation_runs_project_created_idx" ON "evaluation_runs" ("project_id", "created_at");
CREATE INDEX IF NOT EXISTS "evaluation_runs_dataset_idx" ON "evaluation_runs" ("dataset_id", "created_at");

CREATE TABLE IF NOT EXISTS "evaluation_results" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "run_id" uuid NOT NULL REFERENCES "evaluation_runs"("id") ON DELETE CASCADE,
  "dataset_item_id" uuid NOT NULL REFERENCES "dataset_items"("id") ON DELETE CASCADE,
  "trace_id" uuid REFERENCES "traces"("id") ON DELETE SET NULL,
  "evaluator_name" text NOT NULL,
  "evaluator_type" text NOT NULL,
  "evaluator_version" text NOT NULL,
  "passed" boolean NOT NULL,
  "score" double precision NOT NULL,
  "reason" text NOT NULL,
  "duration_ms" integer DEFAULT 0 NOT NULL,
  "estimated_cost_usd" double precision DEFAULT 0 NOT NULL,
  "details" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "evaluation_results_run_id_idx" ON "evaluation_results" ("run_id");
CREATE INDEX IF NOT EXISTS "evaluation_results_item_id_idx" ON "evaluation_results" ("dataset_item_id");
