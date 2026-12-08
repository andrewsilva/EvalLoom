# EvalLoom — Architecture Overview (v0.1.0)

## Design Philosophy

EvalLoom is built as a **Modular Monolith** following **Clean Architecture** and **Dependency Inversion**. Domain rules (`@evalloom/core`) have zero dependencies on HTTP frameworks, ORMs, or LLM provider SDKs.

## Dependency Graph

```mermaid
flowchart TD
    Example["examples/basic-agent"] --> SDK["@evalloom/sdk"]
    SDK --> Contracts["@evalloom/contracts"]
    Web["apps/web (Angular 22)"] --> Contracts
    API["apps/api (Fastify 5)"] --> Contracts
    API --> Core["@evalloom/core"]
    API --> Persistence["@evalloom/persistence"]
    API --> Providers["@evalloom/providers"]
    Persistence --> Core
    Persistence --> Contracts
    Providers --> Contracts
    Core --> Evaluations["@evalloom/evaluations"]
    Core --> Contracts
    Evaluations --> Contracts
```

Module boundaries are statically enforced via Nx ESLint rules (`@nx/enforce-module-boundaries`).

## End-to-End Ingestion & Query Flow

```mermaid
flowchart LR
    Agent["Instrumented Agent"] --> SDK["@evalloom/sdk\n(AsyncLocalStorage + Redactor + Batcher)"]
    SDK -- "POST /v1/ingest/batch\n(Authorization: Bearer <key>)" --> API["apps/api\n(Fastify 5 + Zod + OpenAPI)"]
    API --> Core["@evalloom/core\n(Use Cases + Pricing + Redactor)"]
    Core --> Persistence["@evalloom/persistence\n(Drizzle ORM Adapters)"]
    Persistence --> PG[("PostgreSQL 18")]
    Web["apps/web\n(Angular 22 Dashboard)"] -- "REST JSON /v1/*" --> API
```

## MVP Domain Model

1. **Project**: Logical isolation boundary with configurable `captureMode` (`metadata_only` | `redacted` | `full`).
2. **ApiKey**: Project-scoped authentication credential stored strictly as `SHA-256` hash + non-sensitive display prefix.
3. **Agent**: Registered agent identity (`name`, `version`, `framework`, `defaultModel`, `environment`, `tags`, `metadata`).
4. **Trace**: Root agent execution record aggregating latency, token counts, estimated USD cost, and status (`running` | `ok` | `error`).
5. **Span**: Hierarchical operation within a trace (`kind`: `agent` | `llm` | `tool` | `chain` | `custom`), aligned with OpenTelemetry GenAI semantic conventions (`gen_ai.*`).
