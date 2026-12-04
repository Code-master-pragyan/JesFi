const {
  createRunOncePlugin,
  withDangerousMod,
  withProjectBuildGradle,
  withAppBuildGradle,
  withSettingsGradle,
  withAndroidManifest,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MAPPLS_MAVEN_URL = 'https://maven.mappls.com/repository/mappls/';

/**
 * Copies Mappls binary configuration files (*.a.conf and *.a.olf)
 * from mobile-app/mappls/android into android/app/ without altering contents,
 * and stages local signing credentials if available.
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
        console.warn(`[withMappls] Source directory does not exist: ${sourceDir}`);
      } else {
        if (!fs.existsSync(targetDir)) {
          fs.mkdirSync(targetDir, { recursive: true });
        }

        const files = fs.readdirSync(sourceDir);
        let copiedCount = 0;

        for (const file of files) {
          if (file.endsWith('.a.conf') || file.endsWith('.a.olf')) {
            const srcPath = path.join(sourceDir, file);
            const destPath = path.join(targetDir, file);

            const stat = fs.statSync(srcPath);
            if (stat.size > 0) {
              fs.copyFileSync(srcPath, destPath);
              copiedCount++;
              console.log(`[withMappls] Staged Mappls configuration file into android/app/${file}`);
            }
          }
        }

        if (copiedCount === 0) {
          console.warn('[withMappls] Warning: No valid .a.conf or .a.olf files found in mappls/android');
        }
      }

      // Stage EAS signing credentials if present in credentials/
      const credDir = path.join(projectRoot, 'credentials');
      if (fs.existsSync(credDir)) {
        const credFiles = ['eas-production.keystore', 'key.properties'];
        for (const file of credFiles) {
          const src = path.join(credDir, file);
          if (fs.existsSync(src)) {
            if (!fs.existsSync(targetDir)) {
              fs.mkdirSync(targetDir, { recursive: true });
            }
            fs.copyFileSync(src, path.join(targetDir, file));
            if (file === 'key.properties') {
              fs.copyFileSync(src, path.join(platformRoot, file));
            }
            console.log(`[withMappls] Staged signing file into android/app/${file}`);
          }
        }
      }

      return config;
    },
  ]);
};

/**
 * Adds Mappls Maven repository to android/build.gradle
 */
const withMapplsProjectGradle = (config) => {
  return withProjectBuildGradle(config, (config) => {
    let contents = config.modResults.contents;

    if (!contents.includes(MAPPLS_MAVEN_URL)) {
      // Add to allprojects { repositories { ... } }
      const allProjectsPattern = /allprojects\s*\{\s*repositories\s*\{/;
      if (allProjectsPattern.test(contents)) {
        contents = contents.replace(
          allProjectsPattern,
          `allprojects {\n  repositories {\n    maven { url '${MAPPLS_MAVEN_URL}' }`
        );
      } else {
        contents += `\nallprojects {\n  repositories {\n    maven { url '${MAPPLS_MAVEN_URL}' }\n  }\n}\n`;
      }

      // Add to buildscript { repositories { ... } }
      const buildscriptRepoPattern = /buildscript\s*\{\s*repositories\s*\{/;
      if (buildscriptRepoPattern.test(contents)) {
        contents = contents.replace(
          buildscriptRepoPattern,
          `buildscript {\n  repositories {\n    maven { url '${MAPPLS_MAVEN_URL}' }`
        );
      }
    }

    if (!contents.includes('buildStagingDirectory')) {
      const subprojectsBlock = `
subprojects {
  afterEvaluate { p ->
    if (p.hasProperty('android') && p.android.hasProperty('externalNativeBuild')) {
      try {
        if (p.android.externalNativeBuild.cmake) {
          p.android.externalNativeBuild.cmake.buildStagingDirectory = file("C:/tmp/cxx/\${p.name}")
        }
      } catch (Exception ignored) {}
    }
  }
}
`;
      contents += subprojectsBlock;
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

    if (!contents.includes(MAPPLS_MAVEN_URL)) {
      if (contents.includes('dependencyResolutionManagement')) {
        const drmRepoPattern = /dependencyResolutionManagement\s*\{[\s\S]*?repositories\s*\{/;
        if (drmRepoPattern.test(contents)) {
          contents = contents.replace(
            drmRepoPattern,
            (match) => `${match}\n    maven { url '${MAPPLS_MAVEN_URL}' }`
          );
        }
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
      const exists = permissions.some(
        (p) => p.$ && p.$['android:name'] === perm
      );
      if (!exists) {
        permissions.push({
          $: { 'android:name': perm },
        });
      }
    }

    return config;
  });
};

/**
 * Injects custom keystore signing support into android/app/build.gradle
 */
const withMapplsAppGradle = (config) => {
  return withAppBuildGradle(config, (config) => {
    let contents = config.modResults.contents;

    if (!contents.includes('keyPropertiesFile')) {
      const signingConfigDebugPattern = /signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\}\s*\}/;
      const customSigning = `signingConfigs {
        debug {
            def keyPropertiesFile = rootProject.file("key.properties")
            def appKeyPropertiesFile = file("key.properties")
            def keyProperties = new Properties()
            if (keyPropertiesFile.exists()) {
                keyPropertiesFile.withInputStream { keyProperties.load(it) }
            } else if (appKeyPropertiesFile.exists()) {
                appKeyPropertiesFile.withInputStream { keyProperties.load(it) }
            }

            if (keyProperties.containsKey('storeFile')) {
                storeFile file(keyProperties['storeFile'])
                storePassword keyProperties['storePassword']
                keyAlias keyProperties['keyAlias']
                keyPassword keyProperties['keyPassword']
            } else {
                storeFile file('debug.keystore')
                storePassword 'android'
                keyAlias 'androiddebugkey'
                keyPassword 'android'
            }
        }
    }`;

      if (signingConfigDebugPattern.test(contents)) {
        contents = contents.replace(signingConfigDebugPattern, customSigning);
      }
    }

    config.modResults.contents = contents;
    return config;
  });
};

/**
 * Root Mappls Config Plugin
 */
const withMappls = (config) => {
  try {
    const { patchMappls } = require('../scripts/patch-mappls');
    patchMappls();
  } catch (e) {
    console.warn('[withMappls] Note: patchMappls runner warning:', e.message);
  }

  config = withMapplsFiles(config);
  config = withMapplsProjectGradle(config);
  config = withMapplsAppGradle(config);
  config = withMapplsSettings(config);
  config = withMapplsPermissions(config);
  return config;
};

module.exports = createRunOncePlugin(withMappls, 'withMappls', '1.0.0');
