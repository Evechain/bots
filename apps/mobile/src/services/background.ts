import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { loadActiveAgentId } from "./active-agent";
import { MobileEncryptedVault } from "../storage/mobile-vault";
import { DeviceAgentRepository } from "../../../../packages/storage/src/repository";
import { DeviceMemoryStore } from "../../../../packages/storage/src/store";
import { ResidentAgentEngine } from "../../../../packages/runtime/src/engine";

export const RESIDENT_MAINTENANCE_TASK = "EVECHAIN_AGENT_RESIDENT_MAINTENANCE_V1";

TaskManager.defineTask(RESIDENT_MAINTENANCE_TASK, async () => {
  try {
    const agentId = await loadActiveAgentId();
    if (!agentId) return BackgroundTask.BackgroundTaskResult.Success;
    const vault = new MobileEncryptedVault();
    const memory = new DeviceMemoryStore(vault, agentId);
    const profiles = new DeviceAgentRepository(vault);
    const engine = await ResidentAgentEngine.resume(agentId, memory, profiles);
    await engine.updateLifecycle();
    await memory.compact({ keepRecent: 96 });
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function registerResidentMaintenance(): Promise<boolean> {
  const status = await BackgroundTask.getStatusAsync();
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) return false;
  const registered = await TaskManager.isTaskRegisteredAsync(RESIDENT_MAINTENANCE_TASK);
  if (!registered) {
    await BackgroundTask.registerTaskAsync(RESIDENT_MAINTENANCE_TASK, { minimumInterval: 15 });
  }
  return true;
}
export async function triggerResidentMaintenanceForDevelopment(): Promise<boolean> {
  if (!__DEV__) throw new Error("Manual background-task trigger is development-only");
  return BackgroundTask.triggerTaskWorkerForTestingAsync();
}
