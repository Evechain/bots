/** Minimal platform-neutral contract for device-local encrypted vault implementations. */
export interface JsonVault {
  load<T>(fallback: T): Promise<T>;
  save<T>(value: T): Promise<void>;
}
