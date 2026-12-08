# ADR-0007: Open-Source Governance, Licensing, and Naming

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

The initial project briefing used the working title "AgentOps Lab". Market verification during Phase 0 identified an established direct competitor in the AI agent observability space named **AgentOps** (`agentops.ai`, `AgentOps-AI/agentops`, `agentops` on npm/PyPI) as well as a consulting entity named **AgentOps Labs** (`agentopslabs.net`). Publishing an open-source observability platform and npm SDK under a colliding name would create brand confusion and search friction.

## Decision

1. Adopt **EvalLoom** (npm scope `@evalloom/*`) as the official project name — verified free on the npm registry with no direct competing AI observability product.
2. License the repository under **Apache License 2.0**, providing permissive open-source adoption alongside explicit patent protection preferred by enterprise engineering teams.
3. Maintain all source code, documentation, ADRs, and commit messages in **English**, using **Conventional Commits** and **Semantic Versioning**.

## Consequences

- **Positive:** Distinct, conflict-free open-source brand; clear legal footing for both individual and enterprise adopters; clean npm package naming (`@evalloom/sdk`, `@evalloom/contracts`).
- **Negative:** The existing GitHub repository slug (`AgentOpsLabs`) may be renamed to `evalloom` by the repository owner to match the official project name.
