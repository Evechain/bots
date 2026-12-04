const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");
const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules")
];

// Workspace packages use NodeNext-style ".js" specifiers for TypeScript source.
// Metro needs to resolve those specifiers to the corresponding .ts/.tsx source
// when no JavaScript file exists. Preserve real .js files and retry only
// unresolved relative .js imports without the suffix.
const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = defaultResolveRequest
    ?? ((resolverContext, name, targetPlatform) =>
      resolverContext.resolveRequest(resolverContext, name, targetPlatform));

  try {
    return resolve(context, moduleName, platform);
  } catch (error) {
    if (!moduleName.startsWith(".") || !moduleName.endsWith(".js")) {
      throw error;
    }
    return resolve(context, moduleName.slice(0, -3), platform);
  }
};

module.exports = config;
