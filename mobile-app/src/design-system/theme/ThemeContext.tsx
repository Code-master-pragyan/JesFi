import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DARK_THEME_COLORS, LIGHT_THEME_COLORS } from './colors';
import {
  BUTTON_HEIGHTS,
  ELEVATION_SCALE,
  ICON_SIZES,
  RADIUS_SCALE,
  SPACING_SCALE
} from './spacing';
import { TYPOGRAPHY_SCALE } from './typography';
import {
  JesFiTheme,
  ThemeColors,
  ThemeMode,
  ThemePreference
} from './types';

/**
 * Builds a concrete JesFiTheme instance
 */
export function buildTheme(mode: ThemeMode): JesFiTheme {
  const isDark = mode === 'dark';
  return {
    mode,
    isDark,
    colors: isDark ? DARK_THEME_COLORS : LIGHT_THEME_COLORS,
    typography: TYPOGRAPHY_SCALE,
    spacing: SPACING_SCALE,
    radius: RADIUS_SCALE,
    elevation: ELEVATION_SCALE,
    icons: ICON_SIZES,
    buttonHeight: BUTTON_HEIGHTS
  };
}

export const lightTheme: JesFiTheme = buildTheme('light');
export const darkTheme: JesFiTheme = buildTheme('dark');

interface ThemeContextValue {
  theme: JesFiTheme;
  mode: ThemeMode;
  isDark: boolean;
  preference: ThemePreference;
  themeMode: ThemePreference;
  setPreference: (pref: ThemePreference) => void;
  setThemeMode: (pref: ThemePreference) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: lightTheme,
  mode: 'light',
  isDark: false,
  preference: 'light',
  themeMode: 'light',
  setPreference: () => {},
  setThemeMode: () => {},
  toggleTheme: () => {}
});

export interface ThemeProviderProps {
  children: React.ReactNode;
  initialPreference?: ThemePreference;
}

/**
 * Global JesFi Theme Provider
 * Defaults to Light theme as per brand specification.
 */
const THEME_STORAGE_KEY = 'jesfi_theme_preference';

export const ThemeProvider: React.FC<ThemeProviderProps> = ({
  children,
  initialPreference = 'light'
}) => {
  const systemColorScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>(initialPreference);

  useEffect(() => {
    AsyncStorage.getItem(THEME_STORAGE_KEY)
      .then((saved) => {
        if (saved === 'light' || saved === 'dark' || saved === 'system') {
          setPreferenceState(saved);
        }
      })
      .catch(() => {});
  }, []);

  const setPreference = (pref: ThemePreference) => {
    setPreferenceState(pref);
    AsyncStorage.setItem(THEME_STORAGE_KEY, pref).catch(() => {});
  };

  const resolvedMode: ThemeMode = useMemo(() => {
    if (preference === 'system') {
      return systemColorScheme === 'dark' ? 'dark' : 'light';
    }
    return preference;
  }, [preference, systemColorScheme]);

  const theme = useMemo(() => buildTheme(resolvedMode), [resolvedMode]);

  const toggleTheme = () => {
    setPreference(preference === 'dark' ? 'light' : 'dark');
  };

  const contextValue = useMemo<ThemeContextValue>(() => ({
    theme,
    mode: resolvedMode,
    isDark: theme.isDark,
    preference,
    themeMode: preference,
    setPreference,
    setThemeMode: setPreference,
    toggleTheme
  }), [theme, resolvedMode, preference]);

  return (
    <ThemeContext.Provider value={contextValue}>
      {children}
    </ThemeContext.Provider>
  );
};

/**
 * Hook to consume current theme
 */
export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}

/**
 * Hook to directly access theme colors
 */
export function useThemeColors(): ThemeColors {
  const { theme } = useTheme();
  return theme.colors;
}

