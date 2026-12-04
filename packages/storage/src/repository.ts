import type { AgentV2 } from "../../shared/src/types.js";
import type { JsonVault } from "./vault.js";
interface ProfileDocument { version: 1; agents: Record<string, AgentV2> }
export class DeviceAgentRepository {
  constructor(private readonly vault: JsonVault) {}
  async load(agentId: string): Promise<AgentV2 | null> {
    const document = await this.vault.load<ProfileDocument>({ version: 1, agents: {} });
    return document.agents[agentId] ?? null;
  }
  async save(agent: AgentV2): Promise<void> {
    const document = await this.vault.load<ProfileDocument>({ version: 1, agents: {} });
    document.agents[agent.agent_id] = agent;
    await this.vault.save(document);
  }
  async removeLocalProfile(agentId: string): Promise<void> {
    const document = await this.vault.load<ProfileDocument>({ version: 1, agents: {} });
    delete document.agents[agentId];
    await this.vault.save(document);
  }
}
