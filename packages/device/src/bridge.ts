import type { JsonVault } from "../../storage/src/vault.js";

/** Adapter contract for iOS Keychain, Android Keystore or a comparable OS-protected store. */
export interface NativeSecureKeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

/** Implements the JSON vault contract using host-native encrypted/keychain storage. */
export class NativeSecureVault implements JsonVault {
  constructor(private readonly store: NativeSecureKeyValueStore, private readonly key = "evechain.bots.vault.v1") {}
  async load<T>(fallback: T): Promise<T> {
    const source = await this.store.getItem(this.key);
    return source === null ? fallback : JSON.parse(source) as T;
  }
  async save<T>(value: T): Promise<void> {
    await this.store.setItem(this.key, JSON.stringify(value));
  }
  async delete(): Promise<void> { await this.store.deleteItem(this.key); }
}

export interface DeviceBackgroundScheduler {
  schedule(taskName: string, earliestAtMs: number): Promise<boolean>;
  cancel(taskName: string): Promise<void>;
}
export interface DevicePermissionBroker {
  requestMicrophone(): Promise<boolean>;
  requestNotifications(): Promise<boolean>;
  requestPhoneOrVoip(): Promise<boolean>;
  requestMessageAccess(): Promise<boolean>;
  canRunInBackground(): Promise<boolean>;
}
