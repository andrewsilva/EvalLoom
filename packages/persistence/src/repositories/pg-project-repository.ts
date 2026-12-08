import type { CaptureMode, CreateProjectInput, Project } from '@evalloom/contracts';
import type { ProjectRepository } from '@evalloom/core';
import { asc, eq } from 'drizzle-orm';
import type { EvalLoomDatabase } from '../client.js';
import { projectsTable } from '../schema.js';

function mapProjectRow(row: typeof projectsTable.$inferSelect): Project {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description ?? null,
    captureMode: row.captureMode,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PgProjectRepository implements ProjectRepository {
  constructor(private readonly db: EvalLoomDatabase) {}

  async create(input: CreateProjectInput): Promise<Project> {
    const [row] = await this.db
      .insert(projectsTable)
      .values({
        name: input.name,
        slug: input.slug,
        description: input.description ?? null,
        captureMode: input.captureMode,
      })
      .returning();

    if (!row) {
      throw new Error('Failed to insert project record');
    }

    return mapProjectRow(row);
  }

  async findById(id: string): Promise<Project | null> {
    const [row] = await this.db
      .select()
      .from(projectsTable)
      .where(eq(projectsTable.id, id))
      .limit(1);

    return row ? mapProjectRow(row) : null;
  }

  async findBySlug(slug: string): Promise<Project | null> {
    const [row] = await this.db
      .select()
      .from(projectsTable)
      .where(eq(projectsTable.slug, slug))
      .limit(1);

    return row ? mapProjectRow(row) : null;
  }

  async list(): Promise<Project[]> {
    const rows = await this.db.select().from(projectsTable).orderBy(asc(projectsTable.createdAt));
    return rows.map(mapProjectRow);
  }

  async updateCaptureMode(id: string, captureMode: CaptureMode): Promise<Project | null> {
    const [row] = await this.db
      .update(projectsTable)
      .set({ captureMode, updatedAt: new Date() })
      .where(eq(projectsTable.id, id))
      .returning();

    return row ? mapProjectRow(row) : null;
  }
}
