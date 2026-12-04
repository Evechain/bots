import {
  AESEncryptionKey,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
} from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { File, Paths } from "expo-file-system";

export interface JsonVault {
  load<T>(fallback: T): Promise<T>;
  save<T>(value: T): Promise<void>;
}

const KEY_NAME = "evechain.bots.mobile.vault-key.v1";
const KEY_SERVICE = "network.evechain.agent.vault";
const FILE_NAME = "evechain-agent-vault-v1.evb";
const AAD = new TextEncoder().encode("evechain-agent-mobile-vault:v1");

function getVaultFile(): File {
  return new File(Paths.document, FILE_NAME);
}

/** SecureStore holds only the 256-bit AES key. The larger encrypted journal stays in app Documents. */
export class MobileEncryptedVault implements JsonVault {
  private async getKeyForRead(fileExists: boolean): Promise<AESEncryptionKey | null> {
    const keyHex = await SecureStore.getItemAsync(KEY_NAME, { keychainService: KEY_SERVICE });
    if (!keyHex) {
      if (fileExists) {
        throw new Error(
          "The secure vault key is missing but encrypted agent data exists. Do not overwrite this vault.",
        );
      }
      return null;
    }
    return AESEncryptionKey.import(keyHex, "hex");
  }

  private async getOrCreateKey(): Promise<AESEncryptionKey> {
    const file = getVaultFile();
    const existing = await this.getKeyForRead(file.exists);
    if (existing) return existing;
    if (!(await SecureStore.isAvailableAsync())) {
      throw new Error("OS secure storage is unavailable on this device");
    }
    const key = await AESEncryptionKey.generate();
    const keyHex = await key.encoded("hex");
    await SecureStore.setItemAsync(KEY_NAME, keyHex, { keychainService: KEY_SERVICE });
    return key;
  }

  async load<T>(fallback: T): Promise<T> {
    const file = getVaultFile();
    if (!file.exists) return fallback;
    const key = await this.getKeyForRead(true);
    if (!key) throw new Error("Encrypted device vault has no usable key");
    const encrypted = await file.bytes();
    if (encrypted.length < 28) throw new Error("Encrypted device vault is truncated");
    const sealed = AESSealedData.fromCombined(encrypted);
    const clear = await aesDecryptAsync(sealed, key, {
      output: "bytes",
      additionalData: AAD,
    });
    if (typeof clear === "string") throw new Error("Expected binary plaintext from the secure vault");
    return JSON.parse(new TextDecoder().decode(clear)) as T;
  }

  async save<T>(value: T): Promise<void> {
    const key = await this.getOrCreateKey();
    const clear = new TextEncoder().encode(JSON.stringify(value));
    const sealed = await aesEncryptAsync(clear, key, { additionalData: AAD });
    const encrypted = await sealed.combined();
    const file = getVaultFile();
    file.create({ overwrite: true, intermediates: true });
    await file.write(encrypted);
  }

  async healthCheck(): Promise<{ secureStore: boolean; vaultExists: boolean }> {
    return {
      secureStore: await SecureStore.isAvailableAsync(),
      vaultExists: getVaultFile().exists,
    };
  }
}
