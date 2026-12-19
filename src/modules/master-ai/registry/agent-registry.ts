import { ConflictError, NotFoundError } from '../../../core/errors';
import { Permission, Role } from '../../auth/permissions';
import {
  AgentAvailability,
  AgentCapability,
  AgentDescriptor,
  AgentRegistry,
  MasterAiAgentId,
  RegisteredAgent,
} from '../contracts/master-ai.types';

/**
 * Centralized registry for specialized LBI AI agents.
 * Prevents duplicate registrations and enforces role/permission-aware capability discovery.
 */
export class MasterAiAgentRegistry implements AgentRegistry {
  private readonly agents = new Map<MasterAiAgentId, RegisteredAgent>();

  public register(agent: RegisteredAgent): void {
    if (this.agents.has(agent.agentId)) {
      throw new ConflictError(
        `Agent "${agent.agentId}" is already registered in MasterAiAgentRegistry`,
        'DUPLICATE_AGENT_REGISTRATION',
      );
    }
    this.agents.set(agent.agentId, agent);
  }

  public getAgent(agentId: MasterAiAgentId): RegisteredAgent | undefined {
    return this.agents.get(agentId);
  }

  public requireAgent(agentId: MasterAiAgentId): RegisteredAgent {
    const agent = this.agents.get(agentId);
    if (!agent) {
      throw new NotFoundError(
        `Agent "${agentId}" is not registered`,
        'AGENT_NOT_REGISTERED',
      );
    }
    return agent;
  }

  public listAgents(): readonly RegisteredAgent[] {
    return Array.from(this.agents.values());
  }

  public findByCapability(capability: AgentCapability): readonly RegisteredAgent[] {
    return Array.from(this.agents.values()).filter((agent) =>
      agent.capabilities.includes(capability),
    );
  }

  public async checkAvailability(agentId: MasterAiAgentId): Promise<AgentAvailability> {
    const agent = this.agents.get(agentId);
    if (!agent) {
      return {
        available: false,
        status: 'UNAVAILABLE',
        reason: `Agent "${agentId}" is not registered.`,
      };
    }
    try {
      return await agent.availability();
    } catch (err) {
      return {
        available: false,
        status: 'UNAVAILABLE',
        reason: err instanceof Error ? err.message : 'Agent availability check failed',
      };
    }
  }

  public async describeAll(): Promise<readonly AgentDescriptor[]> {
    const all = this.listAgents();
    return Promise.all(
      all.map(async (agent) => ({
        agentId: agent.agentId,
        agentName: agent.agentName,
        owner: agent.owner,
        description: agent.description,
        version: agent.version,
        capabilities: agent.capabilities,
        supportedRoles: agent.supportedRoles,
        requiredPermissions: agent.requiredPermissions,
        availability: await this.checkAvailability(agent.agentId),
      })),
    );
  }

  public async discoverForRole(
    role: Role,
    permissions: readonly Permission[],
  ): Promise<readonly AgentDescriptor[]> {
    const permSet = new Set<Permission>(permissions);
    const eligible = this.listAgents().filter((agent) => {
      if (!agent.supportedRoles.includes(role)) {
        return false;
      }
      if (agent.requiredPermissions.length === 0) {
        return true;
      }
      return agent.requiredPermissions.some((perm) => permSet.has(perm));
    });

    return Promise.all(
      eligible.map(async (agent) => ({
        agentId: agent.agentId,
        agentName: agent.agentName,
        owner: agent.owner,
        description: agent.description,
        version: agent.version,
        capabilities: agent.capabilities,
        supportedRoles: agent.supportedRoles,
        requiredPermissions: agent.requiredPermissions,
        availability: await this.checkAvailability(agent.agentId),
      })),
    );
  }
}
