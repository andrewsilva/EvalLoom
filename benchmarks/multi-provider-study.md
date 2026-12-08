# EvalLoom Live Multi-Provider Study (Claude Sonnet 5.5 vs DeepSeek Chat vs Gemini 3.5 Flash Lite)

This report publishes real, unmocked measurements collected directly by **EvalLoom** against live commercial LLM APIs, persisted in **PostgreSQL 18**, and evaluated through deterministic evaluators, **LLM-as-a-Judge**, **CI Regression Gates (`evalloom-gate`)**, and **Deterministic Safe Replay**.

---

## Methodology & Execution Environment

- **Date:** `2026-12-08`
- **Runtime:** Node.js `v22.23.1` (`win32 x64`, AMD Ryzen 5 7600 6-Core)
- **Persistence & Queue:** PostgreSQL `18-alpine` + Valkey `8-alpine` via `docker-compose.yml`
- **Workload:** `examples/multi-provider-agent` — 8 enterprise incident/support triage cases spanning `billing`, `technical`, `security`, and `general` categories (`GOLDEN_INCIDENT_CASES`), requiring strict structured JSON (`{ category, priority, summary }`).
- **Evaluators (5 per case = 40 evaluations per model):**
  1. `category-exact` (`exact_match` on `category`)
  2. `priority-exact` (`exact_match` on `priority`)
  3. `structured-json` (`json_schema` validating required fields and types)
  4. `latency-4s` (`latency_threshold` <= `4000ms`)
  5. `judge-anthropic` (`llm_judge` powered by `claude-sonnet-5-5`, threshold `>= 0.75`)
- **Pricing Catalog:** `PRICING_CATALOG_VERSION = 2026-12-v1` ([model-pricing.ts](../packages/core/src/pricing/model-pricing.ts))
- **Reproduce Locally:**
  ```bash
  # Configure ANTHROPIC_API_KEY, DEEPSEEK_API_KEY, GEMINI_API_KEY in .env
  docker compose up -d
  pnpm --filter @evalloom/persistence db:migrate
  pnpm --filter @evalloom/api dev
  pnpm --filter @evalloom/example-multi-provider-agent start
  ```

---

## 1. Multi-Provider Comparison Matrix (`Live Benchmark 175948`)

| Variant                              | Provider      | Pass Rate (40 checks) | Avg Score |    Avg Latency | Tokens (In / Out) | Estimated Cost (USD) |          Errors | Highlights                               |
| ------------------------------------ | ------------- | --------------------: | --------: | -------------: | ----------------: | -------------------: | --------------: | ---------------------------------------- |
| **`claude-sonnet-5-5`** _(Baseline)_ | Anthropic     |            **100.0%** | **99.2%** |     `1,163 ms` |     `3,267 / 527` |          `$0.011804` |             `0` | Reference baseline & judge               |
| **`deepseek-chat`**                  | DeepSeek      |            **100.0%** | **99.3%** | **`1,098 ms`** |     `2,225 / 285` |      **`$0.000709`** |             `0` | **Best Quality · Fastest · Lowest Cost** |
| **`gemini-3.5-flash-lite`**          | Google Gemini |               `75.0%` |   `79.0%` |    `11,744 ms` |     `1,794 / 245` |          `$0.000209` | `1` _(timeout)_ | Blocked by CI Regression Gate            |

### Key Engineering Findings

1. **94.0% Cost Reduction Without Quality Loss (`claude-sonnet-5-5` -> `deepseek-chat`):**
   - `deepseek-chat` matched `claude-sonnet-5-5` at **100.0% pass rate across all 5 evaluators** — including **100.0%** approval when judged by `claude-sonnet-5-5` itself (`judge-anthropic`) — while running **5.5% faster** (`1,098 ms` vs `1,163 ms`) and costing **94.0% less** (`$0.000709` vs `$0.011804`).
2. **Automated Regression Blocking (`claude-sonnet-5-5` -> `gemini-3.5-flash-lite`):**
   - Although `gemini-3.5-flash-lite` had the lowest token cost (`$0.000209`), 1 of 8 calls timed out and average latency spiked to `11,744 ms`, dropping `latency-4s` pass rate to `25.0%` (`-75.0%`) and overall pass rate to `75.0%` (`-25.0%`).
   - EvalLoom's CI Regression Gate (`evalloom-gate`) automatically returned **exit code `1` (`FAIL`)**, preventing an SLA-breaking model swap from shipping.
3. **Production Provider Quirks Surfaced Immediately:**
   - During live setup, EvalLoom surfaced two real-world vendor changes immediately: Anthropic retired `claude-3-5-haiku-latest` (`2026-02-19`) and deprecated the `temperature` parameter on Claude 5.x models (`HTTP 400`), prompting automatic `temperature` omission/fallback in `@evalloom/providers`.

---

## 2. CI Regression Gate Verdicts (`evalloom-gate`)

### Gate 1: `claude-sonnet-5-5` (Baseline) vs `deepseek-chat` -> **PASS (`exitCode = 0`)**

| Check       |      Baseline |     Candidate |        Delta | Threshold             | Result   |
| ----------- | ------------: | ------------: | -----------: | --------------------- | -------- |
| `pass_rate` |      `100.0%` |      `100.0%` |       `0.0%` | Max drop <= `5.0%`    | **PASS** |
| `avg_score` |       `99.2%` |       `99.3%` |     `+0.05%` | Max drop <= `5.0%`    | **PASS** |
| `latency`   | `1,162.63 ms` | `1,098.13 ms` |  `-64.50 ms` | Max increase <= `50%` | **PASS** |
| `cost`      |   `$0.011804` |   `$0.000709` | `-$0.011095` | Max increase <= `50%` | **PASS** |

### Gate 2: `claude-sonnet-5-5` (Baseline) vs `gemini-3.5-flash-lite` -> **FAIL (`exitCode = 1`)**

| Check       |      Baseline |      Candidate |           Delta | Threshold             | Result   |
| ----------- | ------------: | -------------: | --------------: | --------------------- | -------- |
| `pass_rate` |      `100.0%` |        `75.0%` |        `-25.0%` | Max drop <= `5.0%`    | **FAIL** |
| `avg_score` |       `99.2%` |        `79.0%` |        `-20.2%` | Max drop <= `5.0%`    | **FAIL** |
| `latency`   | `1,162.63 ms` | `11,743.50 ms` | `+10,580.87 ms` | Max increase <= `50%` | **FAIL** |
| `cost`      |   `$0.011804` |    `$0.000209` |    `-$0.011595` | Max increase <= `50%` | **PASS** |

---

## 3. Deterministic Safe Replay (`claude-sonnet-5-5` -> `deepseek-chat`)

Replayed a captured production-like trace (`incident.triage.live`) containing 2 tool spans (`crm.lookup_account [read_only]` and `pagerduty.trigger_escalation [mutating]`):

- **Side Effects Guard:** `1 mutating/external side effect(s) blocked` — `pagerduty.trigger_escalation` was simulated from its recorded fixture (`{ incidentId: "PD-9901", notified: true }`) without firing any live escalation.
- **Per-Trace Cost Delta:** `$0.000900` -> `$0.000194` (**`-78.4%`** cost savings verified on real trace replay).

---

## 4. Measured `@evalloom/sdk` Instrumentation Overhead (`pnpm bench:sdk`)

- **Workload:** `2,000` instrumented `llmSpan` calls (`captureMode=redacted` with secret/PII redaction, `AsyncLocalStorage`, `batchSize=200`).
- **Results:** **`29.2 µs / span`** enqueue + edge redaction overhead (`58.99 ms` vs `0.55 ms` baseline); **`9,484 spans/sec`** end-to-end with 10 loopback HTTP batches (`0` dropped, `0` failed, `+9.18 MB` heap delta).

---

## Limitations & Caveats

- Sample size is `8` curated enterprise triage cases (`40` evaluator checks per model) executed sequentially from a single region (`America/Sao_Paulo`) during a single time window.
- Latency numbers reflect point-in-time network and vendor load conditions (e.g., transient Gemini high-demand latency spikes during this run) and should not be generalized without larger multi-day sampling.
- Judge scores (`judge-anthropic`) were produced by `claude-sonnet-5-5`; self-preference bias is possible when comparing Anthropic outputs against other providers, which is why deterministic evaluators (`exact_match`, `json_schema`, `latency_threshold`) carry 80% of the check weight.
