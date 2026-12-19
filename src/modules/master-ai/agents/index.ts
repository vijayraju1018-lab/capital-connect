import { MasterAiAgentRegistry } from '../registry/agent-registry';
import { adminIntelligenceAgent } from './admin-intelligence.agent';
import { businessIntelligenceAgent } from './business-intelligence.agent';
import { customerIntelligenceAgent } from './customer-intelligence.agent';
import { documentIntelligenceAgent } from './document-intelligence.agent';
import { investorIntelligenceAgent } from './investor-intelligence.agent';

export {
  adminIntelligenceAgent,
  businessIntelligenceAgent,
  customerIntelligenceAgent,
  documentIntelligenceAgent,
  investorIntelligenceAgent,
};

/**
 * Creates a MasterAiAgentRegistry pre-populated with all five specialized LBI agents.
 */
export function createDefaultMasterAiRegistry(): MasterAiAgentRegistry {
  const registry = new MasterAiAgentRegistry();
  registry.register(businessIntelligenceAgent);
  registry.register(investorIntelligenceAgent);
  registry.register(documentIntelligenceAgent);
  registry.register(adminIntelligenceAgent);
  registry.register(customerIntelligenceAgent);
  return registry;
}
