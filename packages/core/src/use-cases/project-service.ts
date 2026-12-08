import type {
  ApiKeySummary,
  CreateApiKeyInput,
  CreateProjectInput,
  CreatedApiKey,
  Project,
} from '@evalloom/contracts';
import { ConflictError, NotFoundError, UnauthorizedError } from '../errors.js';
import type { ApiKeyRepository, ProjectRepository } from '../ports/repositories.js';
import { generateApiKeyMaterial, hashApiKey } from '../security/api-key.js';

export interface ProjectServiceDeps {
  projects: ProjectRepository;
  apiKeys: ApiKeyRepository;
}

export interface AuthenticatedProjectContext {
  project: Project;
  apiKeyId: string;
}

export class ProjectService {
  constructor(private readonly deps: ProjectServiceDeps) {}

  async createProject(input: CreateProjectInput): Promise<Project> {
    const existing = await this.deps.projects.findBySlug(input.slug);
    if (existing) {
      throw new ConflictError(`Project with slug "${input.slug}" already exists`);
    }
    return this.deps.projects.create(input);
  }

  async listProjects(): Promise<Project[]> {
    return this.deps.projects.list();
  }

  async getProjectOrThrow(projectId: string): Promise<Project> {
    const project = await this.deps.projects.findById(projectId);
    if (!project) {
      throw new NotFoundError(`Project "${projectId}" not found`);
    }
    return project;
  }

  async createApiKey(projectId: string, input: CreateApiKeyInput): Promise<CreatedApiKey> {
    await this.getProjectOrThrow(projectId);
    const material = generateApiKeyMaterial();
    const summary = await this.deps.apiKeys.create({
      projectId,
      name: input.name,
      keyPrefix: material.keyPrefix,
      keyHash: material.keyHash,
    });

    return {
      ...summary,
      rawKey: material.rawKey,
    };
  }

  async listApiKeys(projectId: string): Promise<ApiKeySummary[]> {
    await this.getProjectOrThrow(projectId);
    return this.deps.apiKeys.listByProject(projectId);
  }

  async revokeApiKey(projectId: string, keyId: string): Promise<void> {
    await this.getProjectOrThrow(projectId);
    const revoked = await this.deps.apiKeys.revoke(projectId, keyId);
    if (!revoked) {
      throw new NotFoundError(`API key "${keyId}" not found for project "${projectId}"`);
    }
  }

  async authenticateApiKey(rawKey: string): Promise<AuthenticatedProjectContext> {
    const trimmed = rawKey.trim();
    if (!trimmed) {
      throw new UnauthorizedError('Missing API key');
    }

    const keyHash = hashApiKey(trimmed);
    const stored = await this.deps.apiKeys.findActiveByHash(keyHash);
    if (!stored || stored.revokedAt !== null) {
      throw new UnauthorizedError();
    }

    const project = await this.deps.projects.findById(stored.projectId);
    if (!project) {
      throw new UnauthorizedError('Associated project no longer exists');
    }

    // Best-effort touch: never fail authentication if updating lastUsedAt encounters contention.
    void this.deps.apiKeys.touchLastUsed(stored.id, new Date()).catch(() => undefined);

    return { project, apiKeyId: stored.id };
  }
}
