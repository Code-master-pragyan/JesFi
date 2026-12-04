/**
 * JesFi Rider — Mappls Native SDK Compatibility Patch
 *
 * Prevents unprovisioned method runtime errors on physical Android devices:
 *  - enableTrafficStopIcon: Method not Provisioned
 *  - enableTraffic: Method not Provisioned
 *  - enableTrafficClosure: Method not Provisioned
 *  - enableTrafficFreeFlow: Method not Provisioned
 *  - enableTrafficNonFreeFlow: Method not Provisioned
 *  - setLogoGravity: Method not Provisioned
 */

const fs = require('fs');
const path = require('path');

function patchMappls() {
  const projectRoot = path.resolve(__dirname, '..');
  const mapplsDir = path.join(projectRoot, 'node_modules', 'mappls-map-react-native');

  if (!fs.existsSync(mapplsDir)) {
    console.log('[patch-mappls] mappls-map-react-native not found in rider-app/node_modules, skipping patch.');
    return;
  }

  // 1. Patch RCTMGLMapView.java
  const javaFile = path.join(
    mapplsDir,
    'android',
    'src',
    'main',
    'java',
    'com',
    'mappls',
    'sdk',
    'maps',
    'rctmgl',
    'components',
    'mapview',
    'RCTMGLMapView.java'
  );

  if (fs.existsSync(javaFile)) {
    let javaContent = fs.readFileSync(javaFile, 'utf8');
    let javaModified = false;

    const logoPositionPattern = /public void setReactLogoPosition\(ReadableMap position\) \{[\s\S]*?(?=public void setReactCompassEnabled)/;
    const newLogoPositionMethod = `public void setReactLogoPosition(ReadableMap position) {
        // Standard Mappls license does not provision setLogoGravity; keep default logo placement
        mLogoGravity = null;
        mLogoMargins = null;
    }

    `;

    if (logoPositionPattern.test(javaContent) && !javaContent.includes('keep default logo placement')) {
      javaContent = javaContent.replace(logoPositionPattern, newLogoPositionMethod);
      javaModified = true;
    }

    const logoGravityPatterns = [
      /if \(mLogoGravity != null && uiSettings\.getLogoGravity\(\) != mLogoGravity\) \{[\s\S]*?uiSettings\.setLogoGravity\(mLogoGravity\);[\s\S]*?\}/,
      /if \(mLogoGravity != null && uiSettings\.getLogoGravity\(\) != mLogoGravity\) \{[\s\S]*?android\.util\.Log\.w\("RCTMGLMapView", "setLogoGravity not provisioned[\s\S]*?\}\s*\}/
    ];

    const safeLogoGravityCall = `// Standard Mappls license enforces default bottom-left gravity; never call setLogoGravity
        mLogoGravity = null;`;

    for (const pattern of logoGravityPatterns) {
      if (pattern.test(javaContent)) {
        javaContent = javaContent.replace(pattern, safeLogoGravityCall);
        javaModified = true;
      }
    }

    const oldTrafficMethods = `    public void setReactEnableTraffic(boolean enableTraffic){
        isEnableTraffic = enableTraffic;
        if(mMap != null) {
            mMap.enableTraffic(enableTraffic);
        }
    }



    public void  setReactEnableTrafficClosure(boolean enableTrafficClosure){
        isEnableTrafficClosure = enableTrafficClosure;
        if(mMap != null) {
            mMap.enableTrafficClosure(enableTrafficClosure);
        }
    }

    public void setReactEnableTrafficFreeFlow(boolean enableTrafficFreeFlow){
        isEnableTrafficFreeFlow = enableTrafficFreeFlow;
        if(mMap != null) {
            mMap.enableTrafficFreeFlow(enableTrafficFreeFlow);
        }
    }

    public void  setReactEnableTrafficNonFreeFlow(boolean enableTrafficNonFreeFlow){
        isEnableTrafficNonFreeFlow = enableTrafficNonFreeFlow;
        if(mMap != null) {
            mMap.enableTrafficNonFreeFlow(enableTrafficNonFreeFlow);
        }
    }

    public void setReactTrafficStopIcon(boolean trafficStopIcon){
        isEnableTrafficStopIcon = trafficStopIcon;
        if(mMap != null) {
            mMap.enableTrafficStopIcon(trafficStopIcon);
        }
    }`;

    const newTrafficMethods = `    public void setReactEnableTraffic(boolean enableTraffic){
        isEnableTraffic = enableTraffic;
        if(mMap != null && enableTraffic) {
            try {
                mMap.enableTraffic(enableTraffic);
            } catch (Throwable t) {
                android.util.Log.w("RCTMGLMapView", "enableTraffic unprovisioned: " + t.getMessage());
            }
        }
    }



    public void  setReactEnableTrafficClosure(boolean enableTrafficClosure){
        isEnableTrafficClosure = enableTrafficClosure;
        if(mMap != null && isEnableTraffic && enableTrafficClosure) {
            try {
                mMap.enableTrafficClosure(enableTrafficClosure);
            } catch (Throwable t) {
                android.util.Log.w("RCTMGLMapView", "enableTrafficClosure unprovisioned: " + t.getMessage());
            }
        }
    }

    public void setReactEnableTrafficFreeFlow(boolean enableTrafficFreeFlow){
        isEnableTrafficFreeFlow = enableTrafficFreeFlow;
        if(mMap != null && isEnableTraffic && enableTrafficFreeFlow) {
            try {
                mMap.enableTrafficFreeFlow(enableTrafficFreeFlow);
            } catch (Throwable t) {
                android.util.Log.w("RCTMGLMapView", "enableTrafficFreeFlow unprovisioned: " + t.getMessage());
            }
        }
    }

    public void  setReactEnableTrafficNonFreeFlow(boolean enableTrafficNonFreeFlow){
        isEnableTrafficNonFreeFlow = enableTrafficNonFreeFlow;
        if(mMap != null && isEnableTraffic && enableTrafficNonFreeFlow) {
            try {
                mMap.enableTrafficNonFreeFlow(enableTrafficNonFreeFlow);
            } catch (Throwable t) {
                android.util.Log.w("RCTMGLMapView", "enableTrafficNonFreeFlow unprovisioned: " + t.getMessage());
            }
        }
    }

    public void setReactTrafficStopIcon(boolean trafficStopIcon){
        isEnableTrafficStopIcon = trafficStopIcon;
        if(mMap != null && isEnableTraffic && trafficStopIcon) {
            try {
                mMap.enableTrafficStopIcon(trafficStopIcon);
            } catch (Throwable t) {
                android.util.Log.w("RCTMGLMapView", "enableTrafficStopIcon unprovisioned: " + t.getMessage());
            }
        }
    }`;

    if (javaContent.includes(oldTrafficMethods)) {
      javaContent = javaContent.replace(oldTrafficMethods, newTrafficMethods);
      javaModified = true;
    }

    const oldStyleTrafficCalls = `        mMap.enableTraffic(isEnableTraffic);
        mMap.enableTrafficClosure(isEnableTrafficClosure);
        mMap.enableTrafficFreeFlow(isEnableTrafficFreeFlow);
        mMap.enableTrafficNonFreeFlow(isEnableTrafficNonFreeFlow);
        mMap.enableTrafficStopIcon(isEnableTrafficStopIcon);`;

    const newStyleTrafficCalls = `        if (isEnableTraffic) {
            try {
                mMap.enableTraffic(isEnableTraffic);
                mMap.enableTrafficClosure(isEnableTrafficClosure);
                mMap.enableTrafficFreeFlow(isEnableTrafficFreeFlow);
                mMap.enableTrafficNonFreeFlow(isEnableTrafficNonFreeFlow);
                mMap.enableTrafficStopIcon(isEnableTrafficStopIcon);
            } catch (Throwable t) {
                android.util.Log.w("RCTMGLMapView", "Traffic layer not provisioned on current license: " + t.getMessage());
            }
        }`;

    if (javaContent.includes(oldStyleTrafficCalls)) {
      javaContent = javaContent.replace(oldStyleTrafficCalls, newStyleTrafficCalls);
      javaModified = true;
    }

    if (javaModified) {
      fs.writeFileSync(javaFile, javaContent, 'utf8');
      console.log('[patch-mappls] Patched RCTMGLMapView.java for Mappls SDK v2.0.3.');
    } else {
      console.log('[patch-mappls] RCTMGLMapView.java already patched.');
    }
  }

  // 2. Patch MapView.tsx defaults to prevent unprovisioned traffic prop invocation
  const tsxFile = path.join(mapplsDir, 'src', 'components', 'MapView.tsx');
  if (fs.existsSync(tsxFile)) {
    let tsxContent = fs.readFileSync(tsxFile, 'utf8');
    if (tsxContent.includes('enableTraffic = true')) {
      tsxContent = tsxContent
        .replace('enableTraffic = true', 'enableTraffic = false')
        .replace('enableTrafficClosure = true', 'enableTrafficClosure = false')
        .replace('enableTrafficFreeFlow = true', 'enableTrafficFreeFlow = false')
        .replace('enableTrafficNonFreeFlow = true', 'enableTrafficNonFreeFlow = false')
        .replace('enableTrafficStopIcon = true', 'enableTrafficStopIcon = false');
      fs.writeFileSync(tsxFile, tsxContent, 'utf8');
      console.log('[patch-mappls] Patched MapView.tsx traffic defaults.');
    }
  }
}

if (require.main === module) {
  try {
    patchMappls();
  } catch (err) {
    console.error('[patch-mappls] Error:', err.message);
    process.exit(1);
  }
}

module.exports = { patchMappls };
