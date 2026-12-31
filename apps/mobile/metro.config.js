const { getDefaultConfig } = require("expo/metro-config");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Expo inlines these values in JavaScript. Reusing the same transform
// across QA and store exports can put the wrong ad units into either build.
config.cacheVersion = JSON.stringify([
  config.cacheVersion,
  process.env.EXPO_PUBLIC_ADMOB_QA === "true",
  process.env.EXPO_PUBLIC_ADMOB_BANNER_IOS,
  process.env.EXPO_PUBLIC_ADMOB_BANNER_ANDROID,
]);

// Exclude native-only ad modules from web bundling
// (react-native-google-mobile-ads imports native codegen components that crash Metro on web)
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    platform === "web" &&
    moduleName === "react-native-google-mobile-ads"
  ) {
    return { type: "empty" };
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
