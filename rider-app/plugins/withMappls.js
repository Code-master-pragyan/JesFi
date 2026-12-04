const {
  createRunOncePlugin,
  withDangerousMod,
  withProjectBuildGradle,
  withSettingsGradle,
  withAndroidManifest,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MAPPLS_MAVEN_URL = 'https://maven.mappls.com/repository/mappls/';

/**
 * Copies Rider's Mappls binary configuration files (*.a.conf and *.a.olf)
 * from rider-app/mappls/android into android/app/ without altering contents.
 * Fails prebuild with a clear error if either file is missing or empty.
 */
const withMapplsFiles = (config) => {
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const projectRoot = config.modRequest.projectRoot;
      const platformRoot = config.modRequest.platformProjectRoot;

      const sourceDir = path.join(projectRoot, 'mappls', 'android');
      const targetDir = path.join(platformRoot, 'app');

      if (!fs.existsSync(sourceDir)) {
        throw new Error(
          `[withMappls] Rider Mappls configuration directory not found: ${sourceDir}. ` +
            'Place both .a.conf and .a.olf files for com.jesfi.rider in rider-app/mappls/android/.'
        );
      }

      const files = fs.readdirSync(sourceDir);
      const confFiles = files.filter((f) => f.endsWith('.a.conf'));
      const olfFiles = files.filter((f) => f.endsWith('.a.olf'));

      if (confFiles.length === 0 || olfFiles.length === 0) {
        throw new Error(
          `[withMappls] Missing required Mappls license files in ${sourceDir}. ` +
            `Found .a.conf: ${confFiles.length}, .a.olf: ${olfFiles.length}. Both are required.`
        );
      }

      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }

      for (const file of [...confFiles, ...olfFiles]) {
        const srcPath = path.join(sourceDir, file);
        const destPath = path.join(targetDir, file);
        const stat = fs.statSync(srcPath);

        if (stat.size <= 0) {
          throw new Error(`[withMappls] Mappls configuration file is empty: ${srcPath}`);
        }

        fs.copyFileSync(srcPath, destPath);
        console.log(`[withMappls] Staged Rider Mappls configuration file into android/app/${file}`);
      }

      return config;
    },
  ]);
};

/**
 * Adds Mappls Maven repository to android/build.gradle (idempotent)
 */
const withMapplsProjectGradle = (config) => {
  return withProjectBuildGradle(config, (config) => {
    let contents = config.modResults.contents;

    if (!contents.includes(MAPPLS_MAVEN_URL)) {
      const allProjectsPattern = /allprojects\s*\{\s*repositories\s*\{/;
      if (allProjectsPattern.test(contents)) {
        contents = contents.replace(
          allProjectsPattern,
          `allprojects {\n  repositories {\n    maven { url '${MAPPLS_MAVEN_URL}' }`
        );
      } else {
        contents += `\nallprojects {\n  repositories {\n    maven { url '${MAPPLS_MAVEN_URL}' }\n  }\n}\n`;
      }

      const buildscriptRepoPattern = /buildscript\s*\{\s*repositories\s*\{/;
      if (buildscriptRepoPattern.test(contents)) {
        contents = contents.replace(
          buildscriptRepoPattern,
          `buildscript {\n  repositories {\n    maven { url '${MAPPLS_MAVEN_URL}' }`
        );
      }
    }

    config.modResults.contents = contents;
    return config;
  });
};

/**
 * Adds Mappls Maven repository to android/settings.gradle if dependencyResolutionManagement is used
 */
const withMapplsSettings = (config) => {
  return withSettingsGradle(config, (config) => {
    let contents = config.modResults.contents;

    if (!contents.includes(MAPPLS_MAVEN_URL) && contents.includes('dependencyResolutionManagement')) {
      const drmRepoPattern = /dependencyResolutionManagement\s*\{[\s\S]*?repositories\s*\{/;
      if (drmRepoPattern.test(contents)) {
        contents = contents.replace(
          drmRepoPattern,
          (match) => `${match}\n    maven { url '${MAPPLS_MAVEN_URL}' }`
        );
      }
    }

    config.modResults.contents = contents;
    return config;
  });
};

/**
 * Ensures required Android location and network permissions
 */
const withMapplsPermissions = (config) => {
  return withAndroidManifest(config, (config) => {
    const manifest = config.modResults;
    if (!manifest.manifest['uses-permission']) {
      manifest.manifest['uses-permission'] = [];
    }

    const permissions = manifest.manifest['uses-permission'];
    const requiredPermissions = [
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.INTERNET',
      'android.permission.ACCESS_NETWORK_STATE',
    ];

    for (const perm of requiredPermissions) {
      const exists = permissions.some((p) => p.$ && p.$['android:name'] === perm);
      if (!exists) {
        permissions.push({ $: { 'android:name': perm } });
      }
    }

    return config;
  });
};

const withMappls = (config) => {
  try {
    const { patchMappls } = require('../scripts/patch-mappls');
    patchMappls();
  } catch (e) {
    console.warn('[withMappls] Note: patchMappls runner warning:', e.message);
  }

  config = withMapplsFiles(config);
  config = withMapplsProjectGradle(config);
  config = withMapplsSettings(config);
  config = withMapplsPermissions(config);
  return config;
};

module.exports = createRunOncePlugin(withMappls, 'withMappls', '1.0.0');
