import type {
  DatasetItem,
  EvaluationObservation,
  EvaluatorConfig,
  JsonObject,
  JsonValue,
  StructuredFieldType,
} from '@evalloom/contracts';

export const EVALUATOR_ENGINE_VERSION = '2026.12.0';

export interface EvaluatedOutcome {
  evaluatorName: string;
  evaluatorType: EvaluatorConfig['type'];
  evaluatorVersion: string;
  passed: boolean;
  score: number;
  reason: string;
  details: JsonObject;
}

function getValueByPath(
  root: JsonValue | undefined | null,
  fieldPath?: string
): JsonValue | undefined {
  if (root === undefined || root === null) {
    return undefined;
  }
  if (!fieldPath) {
    return root;
  }
  const segments = fieldPath.split('.').filter((part) => part.length > 0);
  let current: JsonValue = root;
  for (const segment of segments) {
    if (current === null || typeof current !== 'object' || Array.isArray(current)) {
      return undefined;
    }
    const next: JsonValue | undefined = current[segment];
    if (next === undefined) {
      return undefined;
    }
    current = next;
  }
  return current;
}

function stringifyForMatch(value: JsonValue | undefined | null): string {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  return JSON.stringify(value);
}

function canonicalizeJson(value: JsonValue): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalizeJson).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(value[k]!)}`).join(',')}}`;
}

function matchesFieldType(value: JsonValue, expected: StructuredFieldType): boolean {
  switch (expected) {
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'array':
      return Array.isArray(value);
    case 'object':
      return value !== null && typeof value === 'object' && !Array.isArray(value);
  }
}

export function evaluateObservation(
  config: EvaluatorConfig,
  item: Pick<DatasetItem, 'expectedOutput' | 'expectedToolCalls'>,
  observation: EvaluationObservation
): EvaluatedOutcome {
  const evaluatorName = config.name ?? config.type;

  switch (config.type) {
    case 'exact_match': {
      const actualRaw = getValueByPath(observation.actualOutput, config.fieldPath);
      const expectedRaw = getValueByPath(item.expectedOutput, config.fieldPath);

      if (expectedRaw === undefined) {
        return {
          evaluatorName,
          evaluatorType: config.type,
          evaluatorVersion: EVALUATOR_ENGINE_VERSION,
          passed: false,
          score: 0,
          reason: config.fieldPath
            ? `Expected output is missing field "${config.fieldPath}"`
            : 'Dataset item has no expectedOutput to compare against',
          details: {},
        };
      }

      if (actualRaw === undefined) {
        return {
          evaluatorName,
          evaluatorType: config.type,
          evaluatorVersion: EVALUATOR_ENGINE_VERSION,
          passed: false,
          score: 0,
          reason: config.fieldPath
            ? `Actual output is missing field "${config.fieldPath}"`
            : 'Observation has no actualOutput',
          details: {},
        };
      }

      let passed = false;
      if (typeof actualRaw === 'string' || typeof expectedRaw === 'string') {
        let a = stringifyForMatch(actualRaw);
        let e = stringifyForMatch(expectedRaw);
        if (config.trim) {
          a = a.trim();
          e = e.trim();
        }
        if (!config.caseSensitive) {
          a = a.toLowerCase();
          e = e.toLowerCase();
        }
        passed = a === e;
      } else {
        passed = canonicalizeJson(actualRaw) === canonicalizeJson(expectedRaw);
      }

      return {
        evaluatorName,
        evaluatorType: config.type,
        evaluatorVersion: EVALUATOR_ENGINE_VERSION,
        passed,
        score: passed ? 1 : 0,
        reason: passed
          ? 'Actual output matches expected output'
          : 'Actual output differs from expected output',
        details: {
          fieldPath: config.fieldPath ?? null,
        },
      };
    }

    case 'contains': {
      const haystackRaw = stringifyForMatch(observation.actualOutput);
      const haystack = config.caseSensitive ? haystackRaw : haystackRaw.toLowerCase();
      const matched: string[] = [];
      const missing: string[] = [];

      for (const needle of config.substrings) {
        const normalizedNeedle = config.caseSensitive ? needle : needle.toLowerCase();
        if (haystack.includes(normalizedNeedle)) {
          matched.push(needle);
        } else {
          missing.push(needle);
        }
      }

      const ratio = config.substrings.length > 0 ? matched.length / config.substrings.length : 1;
      const passed = config.matchAll ? missing.length === 0 : matched.length > 0;

      return {
        evaluatorName,
        evaluatorType: config.type,
        evaluatorVersion: EVALUATOR_ENGINE_VERSION,
        passed,
        score: Number(ratio.toFixed(4)),
        reason: passed
          ? `Matched ${matched.length}/${config.substrings.length} required substring(s)`
          : `Missing substring(s): ${missing.join(', ')}`,
        details: { matched, missing },
      };
    }

    case 'regex': {
      let regex: RegExp;
      try {
        regex = new RegExp(config.pattern, config.flags);
      } catch (err) {
        return {
          evaluatorName,
          evaluatorType: config.type,
          evaluatorVersion: EVALUATOR_ENGINE_VERSION,
          passed: false,
          score: 0,
          reason: `Invalid regex pattern: ${err instanceof Error ? err.message : String(err)}`,
          details: { pattern: config.pattern },
        };
      }

      const text = stringifyForMatch(observation.actualOutput);
      const passed = regex.test(text);

      return {
        evaluatorName,
        evaluatorType: config.type,
        evaluatorVersion: EVALUATOR_ENGINE_VERSION,
        passed,
        score: passed ? 1 : 0,
        reason: passed
          ? `Output matched /${config.pattern}/${config.flags}`
          : `Output did not match /${config.pattern}/${config.flags}`,
        details: { pattern: config.pattern, flags: config.flags },
      };
    }

    case 'json_schema': {
      const actual = observation.actualOutput;
      if (
        actual === undefined ||
        actual === null ||
        typeof actual !== 'object' ||
        Array.isArray(actual)
      ) {
        return {
          evaluatorName,
          evaluatorType: config.type,
          evaluatorVersion: EVALUATOR_ENGINE_VERSION,
          passed: false,
          score: 0,
          reason: 'Actual output is not a JSON object',
          details: {},
        };
      }

      const missingFields: string[] = [];
      for (const field of config.requiredFields) {
        if (!(field in actual) || actual[field] === null || actual[field] === undefined) {
          missingFields.push(field);
        }
      }

      const typeMismatches: string[] = [];
      for (const [field, expectedType] of Object.entries(config.fieldTypes)) {
        if (field in actual && actual[field] !== undefined) {
          if (!matchesFieldType(actual[field]!, expectedType)) {
            typeMismatches.push(`${field} (expected ${expectedType})`);
          }
        }
      }

      const totalChecks = config.requiredFields.length + Object.keys(config.fieldTypes).length;
      const failedChecks = missingFields.length + typeMismatches.length;
      const passed = failedChecks === 0;
      const score =
        totalChecks === 0
          ? 1
          : Math.max(0, Number(((totalChecks - failedChecks) / totalChecks).toFixed(4)));

      const problems: string[] = [];
      if (missingFields.length > 0) {
        problems.push(`missing required field(s): ${missingFields.join(', ')}`);
      }
      if (typeMismatches.length > 0) {
        problems.push(`type mismatch(es): ${typeMismatches.join(', ')}`);
      }

      return {
        evaluatorName,
        evaluatorType: config.type,
        evaluatorVersion: EVALUATOR_ENGINE_VERSION,
        passed,
        score,
        reason: passed ? 'Structured JSON output satisfies schema' : problems.join('; '),
        details: { missingFields, typeMismatches },
      };
    }

    case 'tool_call_accuracy': {
      const expectedTools = item.expectedToolCalls;
      const actualTools = observation.toolCalls;
      const erroredTools = actualTools
        .filter((call) => call.status === 'error')
        .map((call) => call.name);

      if (expectedTools.length === 0) {
        const passed = !config.requireZeroToolErrors || erroredTools.length === 0;
        return {
          evaluatorName,
          evaluatorType: config.type,
          evaluatorVersion: EVALUATOR_ENGINE_VERSION,
          passed,
          score: passed ? 1 : 0,
          reason: passed
            ? 'No expected tools specified and zero tool errors observed'
            : `Tool execution error(s): ${erroredTools.join(', ')}`,
          details: { erroredTools },
        };
      }

      const actualNames = actualTools.map((c) => c.name);
      let matchedCount = 0;
      const missingTools: string[] = [];

      if (config.ordered) {
        let cursor = 0;
        for (const expected of expectedTools) {
          const idx = actualNames.indexOf(expected, cursor);
          if (idx !== -1) {
            matchedCount += 1;
            cursor = idx + 1;
          } else {
            missingTools.push(expected);
          }
        }
      } else {
        const remaining = [...actualNames];
        for (const expected of expectedTools) {
          const idx = remaining.indexOf(expected);
          if (idx !== -1) {
            matchedCount += 1;
            remaining.splice(idx, 1);
          } else {
            missingTools.push(expected);
          }
        }
      }

      const recall = matchedCount / expectedTools.length;
      const hasBlockingErrors = config.requireZeroToolErrors && erroredTools.length > 0;
      const passed = missingTools.length === 0 && !hasBlockingErrors;
      const score = hasBlockingErrors
        ? Number((recall * 0.5).toFixed(4))
        : Number(recall.toFixed(4));

      const reasons: string[] = [];
      if (missingTools.length > 0) {
        reasons.push(`missing expected tool(s): ${missingTools.join(', ')}`);
      }
      if (hasBlockingErrors) {
        reasons.push(`failed tool call(s): ${erroredTools.join(', ')}`);
      }

      return {
        evaluatorName,
        evaluatorType: config.type,
        evaluatorVersion: EVALUATOR_ENGINE_VERSION,
        passed,
        score,
        reason: passed
          ? `Called all ${expectedTools.length} expected tool(s) without errors`
          : reasons.join('; '),
        details: {
          expectedTools,
          actualTools: actualNames,
          missingTools,
          erroredTools,
        },
      };
    }

    case 'latency_threshold': {
      const durationMs = observation.durationMs;
      const passed = durationMs <= config.maxDurationMs;
      const score = passed
        ? 1
        : Number(
            Math.max(0, Math.min(1, config.maxDurationMs / Math.max(1, durationMs))).toFixed(4)
          );

      return {
        evaluatorName,
        evaluatorType: config.type,
        evaluatorVersion: EVALUATOR_ENGINE_VERSION,
        passed,
        score,
        reason: passed
          ? `Latency ${durationMs}ms within threshold (${config.maxDurationMs}ms)`
          : `Latency ${durationMs}ms exceeded threshold (${config.maxDurationMs}ms)`,
        details: { durationMs, maxDurationMs: config.maxDurationMs },
      };
    }

    case 'cost_threshold': {
      const costUsd = observation.estimatedCostUsd;
      const passed = costUsd <= config.maxCostUsd;
      const score = passed
        ? 1
        : config.maxCostUsd === 0
          ? 0
          : Number(Math.max(0, Math.min(1, config.maxCostUsd / costUsd)).toFixed(4));

      return {
        evaluatorName,
        evaluatorType: config.type,
        evaluatorVersion: EVALUATOR_ENGINE_VERSION,
        passed,
        score,
        reason: passed
          ? `Cost $${costUsd.toFixed(6)} within threshold ($${config.maxCostUsd.toFixed(6)})`
          : `Cost $${costUsd.toFixed(6)} exceeded threshold ($${config.maxCostUsd.toFixed(6)})`,
        details: { estimatedCostUsd: costUsd, maxCostUsd: config.maxCostUsd },
      };
    }

    case 'llm_judge': {
      return {
        evaluatorName,
        evaluatorType: config.type,
        evaluatorVersion: EVALUATOR_ENGINE_VERSION,
        passed: false,
        score: 0,
        reason:
          'llm_judge requires asynchronous provider execution via evaluateWithLlmJudge()',
        details: { provider: config.provider, model: config.model },
      };
    }
  }
}
