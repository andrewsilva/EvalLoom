import type { ApiKeySummary } from '@evalloom/contracts';
import type { ApiKeyRepository, StoredApiKey } from '@evalloom/core';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { EvalLoomDatabase } from '../client.js';
import { apiKeysTable } from '../schema.js';

function mapApiKeyRow(row: typeof apiKeysTable.$inferSelect): ApiKeySummary {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    keyPrefix: row.keyPrefix,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export class PgApiKeyRepository implements ApiKeyRepository {
  constructor(private readonly db: EvalLoomDatabase) {}

  async create(params: {
    projectId: string;
    name: string;
    keyPrefix: string;
    keyHash: string;
  }): Promise<ApiKeySummary> {
    const [row] = await this.db
      .insert(apiKeysTable)
      .values({
        projectId: params.projectId,
        name: params.name,
        keyPrefix: params.keyPrefix,
        keyHash: params.keyHash,
      })
      .returning();

    if (!row) {
      throw new Error('Failed to insert API key record');
    }

    return mapApiKeyRow(row);
  }

  async findActiveByHash(keyHash: string): Promise<StoredApiKey | null> {
    const [row] = await this.db
      .select()
      .from(apiKeysTable)
      .where(and(eq(apiKeysTable.keyHash, keyHash), isNull(apiKeysTable.revokedAt)))
      .limit(1);

    if (!row) {
      return null;
    }

    return {
      ...mapApiKeyRow(row),
      keyHash: row.keyHash,
    };
  }

  async listByProject(projectId: string): Promise<ApiKeySummary[]> {
    const rows = await this.db
      .select()
      .from(apiKeysTable)
      .where(eq(apiKeysTable.projectId, projectId))
      .orderBy(desc(apiKeysTable.createdAt));

    return rows.map(mapApiKeyRow);
  }

  async revoke(projectId: string, keyId: string): Promise<boolean> {
    const rows = await this.db
      .update(apiKeysTable)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(apiKeysTable.id, keyId),
          eq(apiKeysTable.projectId, projectId),
          isNull(apiKeysTable.revokedAt)
        )
      )
      .returning({ id: apiKeysTable.id });

    return rows.length > 0;
  }

  async touchLastUsed(keyId: string, usedAt: Date): Promise<void> {
    await this.db
      .update(apiKeysTable)
      .set({ lastUsedAt: usedAt })
      .where(eq(apiKeysTable.id, keyId));
  }
}
