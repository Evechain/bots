import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

interface VaultEnvelope {
  version: 1;
  kdf: "scrypt";
  cipher: "aes-256-gcm";
  salt: string;
  nonce: string;
  tag: string;
  ciphertext: string;
}

export interface JsonVault {
  load<T>(fallback: T): Promise<T>;
  save<T>(value: T): Promise<void>;
}

/** A small encrypted file vault for Node-capable hosts. Mobile apps should use OS keychain/keystore adapters. */
export class EncryptedFileVault implements JsonVault {
  constructor(private readonly filePath: string, private readonly passphrase: string) {
    if (passphrase.length < 12) throw new Error("Vault passphrase must be at least 12 characters");
  }

  private key(salt: Buffer): Buffer {
    return scryptSync(this.passphrase, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  }

  async load<T>(fallback: T): Promise<T> {
    let source: string;
    try {
      source = await readFile(this.filePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return fallback;
      throw error;
    }
    const envelope = JSON.parse(source) as VaultEnvelope;
    if (envelope.version !== 1 || envelope.kdf !== "scrypt" || envelope.cipher !== "aes-256-gcm") {
      throw new Error("Unsupported or malformed vault envelope");
    }
    const salt = Buffer.from(envelope.salt, "hex");
    const nonce = Buffer.from(envelope.nonce, "hex");
    const tag = Buffer.from(envelope.tag, "hex");
    const ciphertext = Buffer.from(envelope.ciphertext, "hex");
    if (salt.length !== 16 || nonce.length !== 12 || tag.length !== 16) {
      throw new Error("Vault envelope has invalid cryptographic field lengths");
    }
    const decipher = createDecipheriv("aes-256-gcm", this.key(salt), nonce);
    decipher.setAAD(Buffer.from("evechain-device-vault:v1"));
    decipher.setAuthTag(tag);
    const clear = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(clear.toString("utf8")) as T;
  }

  async save<T>(value: T): Promise<void> {
    const directory = path.dirname(this.filePath);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const salt = randomBytes(16);
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key(salt), nonce);
    cipher.setAAD(Buffer.from("evechain-device-vault:v1"));
    const clear = Buffer.from(JSON.stringify(value), "utf8");
    const ciphertext = Buffer.concat([cipher.update(clear), cipher.final()]);
    const envelope: VaultEnvelope = {
      version: 1, kdf: "scrypt", cipher: "aes-256-gcm",
      salt: salt.toString("hex"), nonce: nonce.toString("hex"),
      tag: cipher.getAuthTag().toString("hex"), ciphertext: ciphertext.toString("hex"),
    };
    const temporary = this.filePath + ".tmp-" + process.pid + "-" + Date.now();
    await writeFile(temporary, JSON.stringify(envelope) + "\n", { mode: 0o600, flag: "wx" });
    await chmod(temporary, 0o600);
    await rename(temporary, this.filePath);
    await chmod(this.filePath, 0o600).catch(() => undefined);
  }
}
