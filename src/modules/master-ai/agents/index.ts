import { MasterAiAgentRegistry } from '../registry/agent-registry';
import { adminIntelligenceAgent } from './admin-intelligence.agent';
import { businessIntelligenceAgent } from './business-intelligence.agent';
import { customerIntelligenceAgent } from './customer-intelligence.agent';
import { documentIntelligenceAgent } from './document-intelligence.agent';
import { investorIntelligenceAgent } from './investor-intelligence.agent';
import {
  dealIntelligenceAgent,
  decisionIntelligenceAgent,
  financialAnalysisAgent,
  opportunityMatchingAgent,
  riskAssessmentAgent,
} from './specialist-agents';

export {
  adminIntelligenceAgent,
  businessIntelligenceAgent,
  customerIntelligenceAgent,
  dealIntelligenceAgent,
  decisionIntelligenceAgent,
  documentIntelligenceAgent,
  financialAnalysisAgent,
  investorIntelligenceAgent,
  opportunityMatchingAgent,
  riskAssessmentAgent,
};

/**
 * Creates a MasterAiAgentRegistry pre-populated with all 10 LBI Master AI agents
 * (Business, Investor, Financial, Risk, Document, Opportunity Matching, Decision,
 * Deal, Admin Governance, and Customer Discovery).
 */
export function createDefaultMasterAiRegistry(): MasterAiAgentRegistry {
  const registry = new MasterAiAgentRegistry();
  registry.register(businessIntelligenceAgent);
  registry.register(investorIntelligenceAgent);
  registry.register(financialAnalysisAgent);
  registry.register(riskAssessmentAgent);
  registry.register(documentIntelligenceAgent);
  registry.register(opportunityMatchingAgent);
  registry.register(decisionIntelligenceAgent);
  registry.register(dealIntelligenceAgent);
  registry.register(adminIntelligenceAgent);
  registry.register(customerIntelligenceAgent);
  return registry;
}
