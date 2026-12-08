import type { CaptureMode, JsonObject, JsonValue, SpanError } from '@evalloom/contracts';

const REDACTED_MARKER = '[REDACTED]';
const TRUNCATED_MARKER = '[TRUNCATED]';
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

export interface RedactionOptions {
  captureMode: CaptureMode;
  maxPayloadBytes?: number;
}

export function redactString(value: string, redactPii: boolean): string {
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

function redactRecursive(
  value: JsonValue,
  redactPii: boolean,
  depth: number
): JsonValue {
  if (depth > MAX_TRAVERSAL_DEPTH) {
    return TRUNCATED_MARKER;
  }

  if (typeof value === 'string') {
    return redactString(value, redactPii);
  }

  if (value === null || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactRecursive(item, redactPii, depth + 1));
  }

  const sanitizedObject: JsonObject = {};
  for (const [key, entryValue] of Object.entries(value)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      sanitizedObject[key] = REDACTED_MARKER;
    } else {
      sanitizedObject[key] = redactRecursive(entryValue, redactPii, depth + 1);
    }
  }
  return sanitizedObject;
}

function enforceSizeLimit(value: JsonValue, maxPayloadBytes: number): JsonValue {
  const serialized = JSON.stringify(value);
  if (Buffer.byteLength(serialized, 'utf8') <= maxPayloadBytes) {
    return value;
  }

  const previewLength = Math.max(256, Math.min(2048, Math.floor(maxPayloadBytes / 4)));
  return {
    truncated: true,
    originalBytes: Buffer.byteLength(serialized, 'utf8'),
    preview: serialized.slice(0, previewLength),
  };
}

export function sanitizePayload(
  payload: JsonValue | undefined,
  options: RedactionOptions
): JsonValue | null {
  if (payload === undefined || options.captureMode === 'metadata_only') {
    return null;
  }

  const redactPii = options.captureMode === 'redacted';
  const sanitized = redactRecursive(payload, redactPii, 0);
  return enforceSizeLimit(sanitized, options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES);
}

export function sanitizeAttributes(
  attributes: JsonObject,
  captureMode: CaptureMode
): JsonObject {
  const redactPii = captureMode !== 'full';
  const sanitized = redactRecursive(attributes, redactPii, 0);
  if (sanitized !== null && typeof sanitized === 'object' && !Array.isArray(sanitized)) {
    return sanitized;
  }
  return {};
}

export function sanitizeSpanError(
  error: SpanError | undefined,
  captureMode: CaptureMode
): SpanError | null {
  if (!error) {
    return null;
  }

  const redactPii = captureMode !== 'full';
  return {
    name: error.name,
    message: redactString(error.message, redactPii),
    ...(error.code !== undefined ? { code: error.code } : {}),
    ...(captureMode !== 'metadata_only' && error.stack !== undefined
      ? { stack: redactString(error.stack, redactPii) }
      : {}),
    ...(error.retryable !== undefined ? { retryable: error.retryable } : {}),
  };
}
