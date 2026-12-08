# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **EvalLoom**, please **do not** open a public GitHub issue.

Instead, report it privately using **GitHub Security Advisories** ("Report a vulnerability" under the repository's **Security** tab) with:

- A clear description of the vulnerability and potential impact
- Steps to reproduce or a minimal proof of concept
- Affected packages or versions
- Any suggested mitigations (optional)

We aim to acknowledge reports within **72 hours** and provide an initial assessment or remediation timeline as quickly as possible.

## Security Design Principles

EvalLoom handles telemetry from AI systems that may process sensitive enterprise data. The project enforces the following baseline security guarantees:

- **API Key Hashing:** Project API keys are stored strictly as cryptographic hashes (`SHA-256`) with a non-sensitive display prefix; raw keys are shown only once at creation time.
- **Project Isolation:** All ingestion and query endpoints enforce strict project scoping derived from the authenticated API key.
- **Default Redaction:** Both `@evalloom/sdk` (edge) and the ingestion API sanitize known secret/credential patterns (Bearer tokens, API keys, passwords, JWTs) by default.
- **Configurable Capture Modes:** Projects control payload capture via explicit policies (`metadata_only`, `redacted`, `full`).
- **No Private Model Reasoning Capture:** EvalLoom captures operational telemetry, tool boundaries, and explicitly permitted inputs/outputs — never private chain-of-thought internals.
- **Side-Effect Safety:** Future replay capabilities will default to deterministic mocked tool fixtures and will never automatically invoke state-mutating tools.
