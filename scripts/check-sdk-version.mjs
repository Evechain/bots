import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => readFile(path.join(root, relative), "utf8");
const [npmManifest, pythonManifest, rustManifest, goSource] = await Promise.all([
  read("sdks/javascript/package.json").then(JSON.parse),
  read("sdks/python/pyproject.toml"),
  read("sdks/rust/Cargo.toml"),
  read("sdks/go/client.go"),
]);

const pythonVersion = pythonManifest.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
const rustPackage = rustManifest.match(/^\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m)?.[1];
const goVersion = goSource.match(/^const Version = "v?([^"]+)"/m)?.[1];
const versions = {
  "JavaScript/TypeScript": npmManifest.version,
  Python: pythonVersion,
  Rust: rustPackage,
  Go: goVersion,
};
const missing = Object.entries(versions).filter(([, version]) => !version);
if (missing.length) {
  console.error("Could not read SDK version metadata:", missing.map(([name]) => name).join(", "));
  process.exit(1);
}
const unique = new Set(Object.values(versions));
if (unique.size !== 1) {
  console.error("SDK release versions are inconsistent:");
  for (const [name, version] of Object.entries(versions)) console.error(`  ${name}: ${version}`);
  process.exit(1);
}
const version = npmManifest.version;
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`Invalid SDK semantic version: ${version}`);
  process.exit(1);
}
const requestedTag = process.argv[2];
if (requestedTag) {
  const normalizedTag = requestedTag.replace(/^v/, "");
  if (normalizedTag !== version) {
    console.error(`Release tag ${requestedTag} does not match SDK package version ${version}.`);
    process.exit(1);
  }
}
console.log(`All four SDKs are aligned at ${version}${requestedTag ? ` for tag ${requestedTag}` : ""}.`);
