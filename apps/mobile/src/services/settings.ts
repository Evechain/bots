import * as SecureStore from "expo-secure-store";
import type { JsonVault } from "../../../../packages/storage/src/vault-types";

export interface MobileSettings {
  apiUrl: string;
  modelUrl: string;
  modelId: string;
  modelProvider: string;
  allowRemoteInference: boolean;
}
export const DEFAULT_MOBILE_SETTINGS: MobileSettings = {
  apiUrl: "http://127.0.0.1:8080",
  modelUrl: "http://127.0.0.1:11434/v1",
  modelId: "",
  modelProvider: "openai-compatible",
  allowRemoteInference: false,
};
const SETTINGS_KEY = "mobile-settings";
const MODEL_KEY_NAME = "evechain.bots.mobile.model-api-key.v1";

export async function loadMobileSettings(vault: JsonVault): Promise<MobileSettings> {
  const root = await vault.load<Record<string, unknown>>({});
  const stored = root[SETTINGS_KEY];
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return { ...DEFAULT_MOBILE_SETTINGS };
  return { ...DEFAULT_MOBILE_SETTINGS, ...(stored as Partial<MobileSettings>) };
}
export async function saveMobileSettings(vault: JsonVault, settings: MobileSettings): Promise<void> {
  const root = await vault.load<Record<string, unknown>>({});
  root[SETTINGS_KEY] = settings;
  await vault.save(root);
}
export async function saveModelApiKey(value: string): Promise<void> {
  if (value.trim()) await SecureStore.setItemAsync(MODEL_KEY_NAME, value.trim());
  else await SecureStore.deleteItemAsync(MODEL_KEY_NAME);
}
export async function loadModelApiKey(): Promise<string> {
  return (await SecureStore.getItemAsync(MODEL_KEY_NAME)) ?? "";
}
