CREATE TABLE IF NOT EXISTS "experiments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "dataset_id" uuid NOT NULL REFERENCES "datasets"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text,
  "status" text DEFAULT 'completed' NOT NULL,
  "highlights" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "experiments_project_created_idx" ON "experiments" ("project_id", "created_at");

CREATE TABLE IF NOT EXISTS "experiment_variants" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "experiment_id" uuid NOT NULL REFERENCES "experiments"("id") ON DELETE CASCADE,
  "variant_name" text NOT NULL,
  "provider" text NOT NULL,
  "model" text NOT NULL,
  "evaluation_run_id" uuid REFERENCES "evaluation_runs"("id") ON DELETE SET NULL,
  "pass_rate" double precision DEFAULT 0 NOT NULL,
  "avg_score" double precision DEFAULT 0 NOT NULL,
  "avg_duration_ms" double precision DEFAULT 0 NOT NULL,
  "total_input_tokens" integer DEFAULT 0 NOT NULL,
  "total_output_tokens" integer DEFAULT 0 NOT NULL,
  "total_estimated_cost_usd" double precision DEFAULT 0 NOT NULL,
  "error_count" integer DEFAULT 0 NOT NULL,
  "config" jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "experiment_variants_experiment_id_idx" ON "experiment_variants" ("experiment_id");
