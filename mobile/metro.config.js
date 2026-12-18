const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const sharedSrcRoot = path.resolve(projectRoot, '../packages/shared/src');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [...(config.watchFolders || []), sharedSrcRoot];

config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
];

config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules || {}),
  '@chopchop/shared': sharedSrcRoot,
};

const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '@chopchop/shared') {
    return {
      filePath: path.join(sharedSrcRoot, 'index.ts'),
      type: 'sourceFile',
    };
  }
  // Support NodeNext .js extensions inside packages/shared/src/*.ts
  if (
    moduleName.startsWith('.') &&
    moduleName.endsWith('.js') &&
    context.originModulePath &&
    path.normalize(context.originModulePath).startsWith(path.normalize(sharedSrcRoot))
  ) {
    const tsName = moduleName.slice(0, -3) + '.ts';
    if (defaultResolveRequest) {
      return defaultResolveRequest(context, tsName, platform);
    }
    return context.resolveRequest(context, tsName, platform);
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
