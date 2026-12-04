import type { AgentV2 } from "../../shared/src/types.js";
import type { JsonVault } from "./vault.js";
interface ProfileDocument { version: 1; agents: Record<string, AgentV2> }
/** Stores profiles under a dedicated key so several components can share one encrypted vault. */
export class DeviceAgentRepository {
  constructor(private readonly vault: JsonVault) {}
  private async root(): Promise<Record<string, unknown>> {
    return this.vault.load<Record<string, unknown>>({});
  }
  private document(root: Record<string, unknown>): ProfileDocument {
    const current = root["agent-profile-store"];
    if (current && typeof current === "object" && !Array.isArray(current)) {
      const candidate = current as Partial<ProfileDocument>;
      if (candidate.version === 1 && candidate.agents && typeof candidate.agents === "object") {
        return candidate as ProfileDocument;
      }
    }
    return { version: 1, agents: {} };
  }
  async load(agentId: string): Promise<AgentV2 | null> {
    const root = await this.root();
    return this.document(root).agents[agentId] ?? null;
  }
  async save(agent: AgentV2): Promise<void> {
    const root = await this.root();
    const document = this.document(root);
    document.agents[agent.agent_id] = agent;
    root["agent-profile-store"] = document;
    await this.vault.save(root);
  }
  async removeLocalProfile(agentId: string): Promise<void> {
    const root = await this.root();
    const document = this.document(root);
    delete document.agents[agentId];
    root["agent-profile-store"] = document;
    await this.vault.save(root);
  }
}
