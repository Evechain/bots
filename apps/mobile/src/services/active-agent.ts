import * as SecureStore from "expo-secure-store";

const ACTIVE_AGENT_KEY = "evechain.bots.mobile.active-agent.v1";

export async function saveActiveAgentId(agentId: string): Promise<void> {
  await SecureStore.setItemAsync(ACTIVE_AGENT_KEY, agentId);
}
export async function loadActiveAgentId(): Promise<string | null> {
  return SecureStore.getItemAsync(ACTIVE_AGENT_KEY);
}
export async function clearActiveAgentId(): Promise<void> {
  await SecureStore.deleteItemAsync(ACTIVE_AGENT_KEY);
}
