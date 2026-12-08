import type { Agent, RegisterAgentInput } from '@evalloom/contracts';
import { NotFoundError } from '../errors.js';
import type { AgentRepository, ProjectRepository } from '../ports/repositories.js';

export interface AgentServiceDeps {
  projects: ProjectRepository;
  agents: AgentRepository;
}

export class AgentService {
  constructor(private readonly deps: AgentServiceDeps) {}

  async registerAgent(projectId: string, input: RegisterAgentInput): Promise<Agent> {
    const project = await this.deps.projects.findById(projectId);
    if (!project) {
      throw new NotFoundError(`Project "${projectId}" not found`);
    }

    return this.deps.agents.upsert(projectId, input);
  }

  async listAgents(projectId: string): Promise<Agent[]> {
    const project = await this.deps.projects.findById(projectId);
    if (!project) {
      throw new NotFoundError(`Project "${projectId}" not found`);
    }

    return this.deps.agents.listByProject(projectId);
  }
}
