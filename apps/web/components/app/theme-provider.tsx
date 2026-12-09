"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { type ResolvedTheme, type Theme, themeClass, themeCookie } from "@/lib/theme";

interface ThemeContextValue {
  /** The user's choice ("system" follows the OS). */
  theme: Theme;
  setTheme: (theme: Theme) => void;
  /** What is actually shown. */
  resolvedTheme: ResolvedTheme;
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

const ThemeContext = createContext<ThemeContextValue>({
  theme: "system",
  setTheme: () => {},
  resolvedTheme: "light",
});

function systemTheme(): ResolvedTheme {
  return typeof window !== "undefined" && window.matchMedia?.(DARK_QUERY).matches ? "dark" : "light";
}

/** Sets the <html> class for a choice with transitions suppressed for one frame (no colour fades). */
function applyThemeClass(theme: Theme): void {
  const root = document.documentElement;
  const style = document.createElement("style");
  style.appendChild(document.createTextNode("*,*::before,*::after{transition:none!important}"));
  document.head.appendChild(style);
  root.classList.remove("light", "dark");
  const cls = themeClass(theme);
  if (cls) root.classList.add(cls);
  // Force a reflow, then re-enable transitions on the next frame.
  void window.getComputedStyle(document.body).opacity;
  window.setTimeout(() => style.remove(), 1);
}

/**
 * Theme state. `initialTheme` comes from the `theme` cookie, read by the root layout, which also
 * rendered the matching <html> class (so there is no flash and no bootstrap script). `setTheme`
 * writes the cookie and swaps the class immediately; "system" is resolved by CSS, `resolvedTheme`
 * mirrors it via matchMedia for consumers such as the toaster.
 */
export function ThemeProvider({
  initialTheme = "system",
  children,
}: {
  initialTheme?: Theme;
  children: React.ReactNode;
}) {
  const [theme, setThemeState] = useState<Theme>(initialTheme);
  const [system, setSystem] = useState<ResolvedTheme>("light");

  useEffect(() => {
    setSystem(systemTheme());
    const mql = window.matchMedia?.(DARK_QUERY);
    const onChange = () => setSystem(systemTheme());
    mql?.addEventListener?.("change", onChange);
    return () => mql?.removeEventListener?.("change", onChange);
  }, []);

  const setTheme = useCallback((next: Theme) => {
    // biome-ignore lint/suspicious/noDocumentCookie: a constant-valued preference cookie
    document.cookie = themeCookie(next);
    applyThemeClass(next);
    setThemeState(next);
  }, []);

  const resolvedTheme: ResolvedTheme = theme === "system" ? system : theme;
  const value = useMemo(() => ({ theme, setTheme, resolvedTheme }), [theme, setTheme, resolvedTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
