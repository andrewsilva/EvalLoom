import { DatasetItemInputSchema, type DatasetItemInput } from '@evalloom/contracts';

export function parseDatasetJsonl(jsonl: string): DatasetItemInput[] {
  const lines = jsonl
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    throw new Error('JSONL payload contains no non-empty lines');
  }

  const parsedItems: DatasetItemInput[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch {
      throw new Error(`Invalid JSON on JSONL line ${i + 1}`);
    }

    const result = DatasetItemInputSchema.safeParse(raw);
    if (!result.success) {
      const issue = result.error.issues[0];
      throw new Error(
        `Invalid dataset item on JSONL line ${i + 1}: ${issue?.path.join('.') || 'item'} ${issue?.message ?? 'failed validation'}`
      );
    }

    parsedItems.push(result.data);
  }

  return parsedItems;
}
