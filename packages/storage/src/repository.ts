import type { AgentV2 } from "../../shared/src/types.js";
import type { JsonVault } from "./vault-types.js";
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


export interface DeviceAgentPrivateKeyRecord {
  public_key_hex: string;
  private_key_hex: string;
}

/** Keeps Agent signing material inside the host's encrypted device vault. */
export class DeviceAgentKeyRepository {
  constructor(private readonly vault: JsonVault) {}

  async persist(agentId: string, record: DeviceAgentPrivateKeyRecord): Promise<void> {
    if (!/^[0-9a-f]{64}$/i.test(record.public_key_hex)
      || !/^[0-9a-f]{64}$/i.test(record.private_key_hex)) {
      throw new Error("Agent key record must contain 32-byte Ed25519 hex values");
    }
    const root = await this.vault.load<Record<string, unknown>>({});
    const raw = root["agent-device-key-store"];
    const keys = raw && typeof raw === "object" && !Array.isArray(raw)
      ? raw as Record<string, DeviceAgentPrivateKeyRecord> : {};
    keys[agentId] = { ...record };
    root["agent-device-key-store"] = keys;
    await this.vault.save(root);
  }

  async load(agentId: string): Promise<DeviceAgentPrivateKeyRecord | null> {
    const root = await this.vault.load<Record<string, unknown>>({});
    const raw = root["agent-device-key-store"];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const record = (raw as Record<string, DeviceAgentPrivateKeyRecord>)[agentId];
    if (!record) return null;
    if (!/^[0-9a-f]{64}$/i.test(record.public_key_hex)
      || !/^[0-9a-f]{64}$/i.test(record.private_key_hex)) {
      throw new Error("Stored Agent key record is malformed");
    }
    return { ...record };
  }

  async remove(agentId: string): Promise<void> {
    const root = await this.vault.load<Record<string, unknown>>({});
    const raw = root["agent-device-key-store"];
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      delete (raw as Record<string, DeviceAgentPrivateKeyRecord>)[agentId];
      root["agent-device-key-store"] = raw;
      await this.vault.save(root);
    }
  }
}
