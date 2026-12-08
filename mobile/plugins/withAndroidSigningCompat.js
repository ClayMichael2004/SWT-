const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * Official config plugin enabling v1 (JAR) alongside v2 and v3 APK signing schemes
 * so builds comply with modern Android 14-16 while installing reliably on Android 7-10 devices.
 */
function withAndroidSigningCompat(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== 'groovy') {
      return cfg;
    }

    const marker = '// swt-android-signing-compat';
    if (cfg.modResults.contents.includes(marker)) {
      return cfg;
    }

    const signingSnippet = [
      '',
      marker,
      'android.signingConfigs.configureEach { signingCfg ->',
      '    signingCfg.enableV1Signing = true',
      '    signingCfg.enableV2Signing = true',
      '    signingCfg.enableV3Signing = true',
      '}',
      '',
    ].join('\n');

    cfg.modResults.contents += signingSnippet;
    return cfg;
  });
}

module.exports = withAndroidSigningCompat;
