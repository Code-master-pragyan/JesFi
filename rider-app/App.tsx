import React, { useEffect } from 'react';
import { View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as ExpoSplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { AuthProvider } from './src/context/AuthContext';
import { AppNavigator } from './src/navigation/AppNavigator';
import { CUSTOM_FONT_MAP } from './src/design-system/fonts';
import { DevDiagnosticsBanner } from './src/components/DevDiagnosticsBanner';
import { ErrorBoundary } from './src/components/ErrorBoundary';

// Prevent native splash screen from auto-hiding until custom fonts are loaded
ExpoSplashScreen.preventAutoHideAsync().catch(() => {});

export default function App() {
  const [fontsLoaded, fontError] = useFonts(CUSTOM_FONT_MAP);

  useEffect(() => {
    async function hideSplash() {
      if (fontsLoaded || fontError) {
        if (fontError) {
          console.warn('JesFi Rider custom fonts failed to load; using system fallback:', fontError);
        }
        await ExpoSplashScreen.hideAsync().catch(() => {});
      }
    }
    hideSplash();
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    // Keep native splash screen visible until fonts are loaded
    return null;
  }

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <AuthProvider>
          <StatusBar style="dark" backgroundColor="#FFFFFF" />
          <View style={{ flex: 1 }}>
            <AppNavigator />
            <DevDiagnosticsBanner fontsLoaded={fontsLoaded} fontError={fontError} />
          </View>
        </AuthProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}
