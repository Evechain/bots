import { EvechainClient } from "../../../../packages/network/src/client";
import { EntityDirectory } from "../../../../packages/network/src/directory";
import { MemoryNonceProvider } from "../../../../packages/network/src/signers.native";
import type { EntityManifest } from "../../../../packages/shared/src/types";

export async function discoverPublicEntities(
  apiUrl: string,
): Promise<{ networkId: string; height: number | null; entities: EntityManifest[] }> {
  const client = new EvechainClient(apiUrl.trim(), new MemoryNonceProvider());
  const info = await client.connect();
  const directory = new EntityDirectory(client);
  const entities = await directory.listPublicEntities({ maxEvents: 100_000 });
  return {
    networkId: info.network_id,
    height: typeof info.height === "number" ? info.height : null,
    entities,
  };
}
