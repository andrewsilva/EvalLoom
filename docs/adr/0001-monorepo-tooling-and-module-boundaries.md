# ADR-0001: Monorepo Tooling and Module Boundaries

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

EvalLoom spans multiple tightly coordinated TypeScript components: shared contracts, pure domain logic, PostgreSQL persistence adapters, an HTTP ingestion/query API, a publishable TypeScript SDK, an Angular operational dashboard, and executable example agents. Without strict dependency governance, domain logic quickly leaks framework or ORM dependencies, and shared contracts drift across client and server.

Additionally, Angular v22 enforces a strict peer dependency on TypeScript `6.0.x` (`>=6.0.0 <6.1.0`), requiring coordinated compiler versioning across the workspace.

## Decision

1. Use **Nx v24** with **pnpm** workspaces as the monorepo orchestrator.
2. Standardize on **TypeScript 6.0.x** in `strict` mode (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` where pragmatic, no unjustified `any`).
3. Enforce architectural dependency direction via `@nx/enforce-module-boundaries` lint rules using explicit project tags:
   - `scope:contracts` → depends on nothing internal.
   - `scope:core` → may depend only on `scope:contracts`.
   - `scope:persistence` → may depend only on `scope:core` and `scope:contracts`.
   - `scope:api` → may depend on `scope:core`, `scope:contracts`, and `scope:persistence`.
   - `scope:sdk` → may depend only on `scope:contracts` (zero server/DB dependencies).
   - `scope:web` → may depend only on `scope:contracts`.

## Consequences

- **Positive:** Compile-time and lint-time prevention of Clean Architecture violations; shared Zod contracts stay synchronized across SDK, API, and Web; affected-only CI execution keeps feedback fast.
- **Negative:** Initial workspace setup requires maintaining Nx project metadata and TS project configuration; upgrading to TypeScript 7.x is deferred until Angular widens its peer range.
