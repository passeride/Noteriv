const { withAppBuildGradle, withGradleProperties, withProjectBuildGradle } = require('expo/config-plugins');

module.exports = function withAndroidInk(config) {
  config = withProjectBuildGradle(config, config => {
    const build = config.modResults;
    if (build.contents.includes('https://repo.boox.com/repository/maven-public/')) return config;
    build.contents += `
allprojects {
  repositories {
    maven {
      url 'https://repo.boox.com/repository/maven-public/'
      content { includeGroup 'com.onyx.android.sdk' }
    }
  }
}
`;
    return config;
  });
  config = withAppBuildGradle(config, config => {
    // The vendor rules keep public classes across the entire app, including AndroidX.
    // The ink module supplies the rules required by its native entry points.
    const rule = "android.buildTypes.release.optimization.keepRules.ignoreFrom('com.onyx.android.sdk:onyxsdk-pen:1.5.4.4')";
    if (!config.modResults.contents.includes(rule)) config.modResults.contents += `\n${rule}\n`;
    return config;
  });
  return withGradleProperties(config, config => {
    // React Native and the BOOX pen SDK both ship the NDK runtime.
    const key = 'android.packagingOptions.pickFirsts';
    const runtime = '**/libc++_shared.so';
    const existing = config.modResults.find(item => item.type === 'property' && item.key === key);
    if (!existing) config.modResults.push({ type: 'property', key, value: runtime });
    else if (!existing.value.split(',').includes(runtime)) existing.value += `,${runtime}`;
    return config;
  });
};
