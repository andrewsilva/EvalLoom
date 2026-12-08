import type { Agent, RegisterAgentInput } from '@evalloom/contracts';
import type { AgentRepository } from '@evalloom/core';
import { and, asc, eq } from 'drizzle-orm';
import type { EvalLoomDatabase } from '../client.js';
import { agentsTable } from '../schema.js';

function mapAgentRow(row: typeof agentsTable.$inferSelect): Agent {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    version: row.version,
    description: row.description ?? null,
    framework: row.framework,
    defaultModel: row.defaultModel ?? null,
    environment: row.environment,
    tags: row.tags,
    metadata: row.metadata,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PgAgentRepository implements AgentRepository {
  constructor(private readonly db: EvalLoomDatabase) {}

  async upsert(projectId: string, input: RegisterAgentInput): Promise<Agent> {
    const now = new Date();
    const [row] = await this.db
      .insert(agentsTable)
      .values({
        projectId,
        name: input.name,
        version: input.version,
        description: input.description ?? null,
        framework: input.framework,
        defaultModel: input.defaultModel ?? null,
        environment: input.environment,
        tags: input.tags,
        metadata: input.metadata,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [agentsTable.projectId, agentsTable.name, agentsTable.version],
        set: {
          description: input.description ?? null,
          framework: input.framework,
          defaultModel: input.defaultModel ?? null,
          environment: input.environment,
          tags: input.tags,
          metadata: input.metadata,
          updatedAt: now,
        },
      })
      .returning();

    if (!row) {
      throw new Error('Failed to upsert agent record');
    }

    return mapAgentRow(row);
  }

  async findById(projectId: string, agentId: string): Promise<Agent | null> {
    const [row] = await this.db
      .select()
      .from(agentsTable)
      .where(and(eq(agentsTable.id, agentId), eq(agentsTable.projectId, projectId)))
      .limit(1);

    return row ? mapAgentRow(row) : null;
  }

  async findByNameAndVersion(
    projectId: string,
    name: string,
    version: string
  ): Promise<Agent | null> {
    const [row] = await this.db
      .select()
      .from(agentsTable)
      .where(
        and(
          eq(agentsTable.projectId, projectId),
          eq(agentsTable.name, name),
          eq(agentsTable.version, version)
        )
      )
      .limit(1);

    return row ? mapAgentRow(row) : null;
  }

  async listByProject(projectId: string): Promise<Agent[]> {
    const rows = await this.db
      .select()
      .from(agentsTable)
      .where(eq(agentsTable.projectId, projectId))
      .orderBy(asc(agentsTable.name), asc(agentsTable.version));

    return rows.map(mapAgentRow);
  }
}
