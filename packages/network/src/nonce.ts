/** Platform-neutral interface for durable, per-network/per-actor transaction nonces. */
export interface NonceProvider {
  reserve(networkId: string, actorPublicKey: string, minimumNextNonce?: number): Promise<number>;
}
