import { createContext, useContext } from 'react';
import type { ThemePreference } from '../types/domain';

export interface ThemeContextValue {
  /** What the user picked: light, dark, or follow the device. */
  preference: ThemePreference;
  /** Actual theme currently applied to the document. */
  resolved: 'light' | 'dark';
  setPreference: (next: ThemePreference) => void;
}

export const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside <ThemeProvider>');
  return value;
}
