const { withGradleProperties, withProjectBuildGradle } = require('expo/config-plugins');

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
