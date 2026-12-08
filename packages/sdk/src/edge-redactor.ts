import type { CaptureMode, JsonObject, JsonValue, SpanError } from '@evalloom/contracts';

const REDACTED_MARKER = '[REDACTED]';
const TRUNCATED_MARKER = '[TRUNCATED]';
const CIRCULAR_MARKER = '[CIRCULAR]';
const DEFAULT_MAX_PAYLOAD_BYTES = 64 * 1024;
const MAX_TRAVERSAL_DEPTH = 16;

const SENSITIVE_KEY_PATTERN =
  /^(authorization|proxy-authorization|api[_-]?key|x-api-key|token|access[_-]?token|refresh[_-]?token|id[_-]?token|secret|client[_-]?secret|password|passwd|private[_-]?key|cookie|set-cookie|credential|credentials|ssn|credit[_-]?card)$/i;

const CREDENTIAL_STRING_PATTERNS: ReadonlyArray<RegExp> = [
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}\b/g,
  /\bevl_live_[A-Za-z0-9_-]{12,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
];

const PII_STRING_PATTERNS: ReadonlyArray<RegExp> = [
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
  /\b(?:\d[ -]*?){13,16}\b/g,
];

export function redactEdgeString(value: string, redactPii: boolean): string {
  let sanitized = value;
  for (const pattern of CREDENTIAL_STRING_PATTERNS) {
    sanitized = sanitized.replace(pattern, REDACTED_MARKER);
  }
  if (redactPii) {
    for (const pattern of PII_STRING_PATTERNS) {
      sanitized = sanitized.replace(pattern, REDACTED_MARKER);
    }
  }
  return sanitized;
}

function toSafeJsonValue(
  value: unknown,
  redactPii: boolean,
  depth: number,
  seen: WeakSet<object>
): JsonValue {
  if (depth > MAX_TRAVERSAL_DEPTH) {
    return TRUNCATED_MARKER;
  }

  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === 'string') {
    return redactEdgeString(value, redactPii);
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : String(value);
  }

  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (typeof value === 'symbol' || typeof value === 'function') {
    return `[${typeof value}]`;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
  }

  if (value instanceof Error) {
    return {
      name: value.name || 'Error',
      message: redactEdgeString(value.message || 'Unknown error', redactPii),
    };
  }

  if (typeof value === 'object') {
    if (seen.has(value)) {
      return CIRCULAR_MARKER;
    }
    seen.add(value);

    if (Array.isArray(value)) {
      const result = value.map((item) => toSafeJsonValue(item, redactPii, depth + 1, seen));
      seen.delete(value);
      return result;
    }

    const sanitizedObject: JsonObject = {};
    for (const [key, entryValue] of Object.entries(value)) {
      if (entryValue === undefined) {
        continue;
      }
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        sanitizedObject[key] = REDACTED_MARKER;
      } else {
        sanitizedObject[key] = toSafeJsonValue(entryValue, redactPii, depth + 1, seen);
      }
    }
    seen.delete(value);
    return sanitizedObject;
  }

  return null;
}

function enforceByteLimit(value: JsonValue, maxPayloadBytes: number): JsonValue {
  const serialized = JSON.stringify(value);
  const byteLength = Buffer.byteLength(serialized, 'utf8');
  if (byteLength <= maxPayloadBytes) {
    return value;
  }

  const previewLength = Math.max(256, Math.min(2048, Math.floor(maxPayloadBytes / 4)));
  return {
    truncated: true,
    originalBytes: byteLength,
    preview: serialized.slice(0, previewLength),
  };
}

export function sanitizeEdgePayload(
  value: unknown,
  options: { captureMode: CaptureMode; maxPayloadBytes?: number }
): JsonValue | undefined {
  if (value === undefined || options.captureMode === 'metadata_only') {
    return undefined;
  }

  const redactPii = options.captureMode === 'redacted';
  const safe = toSafeJsonValue(value, redactPii, 0, new WeakSet<object>());
  return enforceByteLimit(safe, options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES);
}

export function sanitizeEdgeObject(
  value: JsonObject | undefined,
  captureMode: CaptureMode
): JsonObject {
  if (!value) {
    return {};
  }
  const redactPii = captureMode !== 'full';
  const safe = toSafeJsonValue(value, redactPii, 0, new WeakSet<object>());
  if (safe !== null && typeof safe === 'object' && !Array.isArray(safe)) {
    return safe;
  }
  return {};
}

export function normalizeEdgeError(
  error: unknown,
  captureMode: CaptureMode,
  options?: { retryable?: boolean }
): SpanError {
  const redactPii = captureMode !== 'full';

  if (error instanceof Error) {
    const codeCandidate = (error as { code?: unknown }).code;
    const code =
      typeof codeCandidate === 'string' && codeCandidate.length > 0
        ? codeCandidate.slice(0, 120)
        : undefined;

    return {
      name: (error.name || 'Error').slice(0, 120),
      message: redactEdgeString(error.message || 'Unknown error', redactPii).slice(0, 2000),
      ...(code !== undefined ? { code } : {}),
      ...(captureMode !== 'metadata_only' && error.stack
        ? { stack: redactEdgeString(error.stack, redactPii).slice(0, 8000) }
        : {}),
      ...(options?.retryable !== undefined ? { retryable: options.retryable } : {}),
    };
  }

  const message =
    typeof error === 'string' && error.trim().length > 0 ? error : 'Non-Error exception thrown';

  return {
    name: 'Error',
    message: redactEdgeString(message, redactPii).slice(0, 2000),
    ...(options?.retryable !== undefined ? { retryable: options.retryable } : {}),
  };
}
