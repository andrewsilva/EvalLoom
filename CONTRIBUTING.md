# Contributing to EvalLoom

Thank you for your interest in contributing to **EvalLoom**! We value clean engineering, verifiable changes, and thoughtful architectural decisions.

## Engineering Principles

- **TypeScript Strict Mode:** Avoid `any` unless strictly justified and documented.
- **Clean Architecture Boundaries:** Respect Nx module boundary rules. Domain logic in `packages/core` must remain independent of HTTP frameworks, ORMs, and external provider SDKs.
- **Small, Verifiable Increments:** Keep pull requests focused on a single cohesive change.
- **No Unverified Claims:** Never fabricate benchmark numbers, test results, or metrics. Always include reproducible steps and environment details for performance claims.
- **Privacy & Security First:** Never commit secrets, API keys, or unredacted sensitive payloads.

## Commit Convention

This repository follows [Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>(<scope>): <concise imperative summary>
```

Common types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci`, `perf`, `build`.

Examples:
- `docs(adr): add initial architecture decision records 001-007`
- `feat(core): add recursive secret redactor for telemetry payloads`
- `fix(sdk): enforce ring-buffer cap when collector is unreachable`

## Pull Request Checklist

Before requesting review, ensure:

1. All lint checks pass (`pnpm nx run-many -t lint`).
2. Type checking passes across affected projects (`pnpm nx run-many -t typecheck`).
3. Unit and integration tests pass (`pnpm nx run-many -t test`).
4. Relevant documentation or ADRs are updated when introducing architectural changes.
5. No unintended files or unrelated changes are included in the diff.

## Architecture Decision Records (ADRs)

Significant structural or technology decisions must be documented in `docs/adr/` before or alongside implementation. Follow the numbering format `NNNN-kebab-case-title.md`.
