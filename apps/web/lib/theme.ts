// Color theme (light | dark | system) without any React-rendered <script>: React 19 warns about
// <script> elements rendered by components (next-themes and next/script both do that). The choice
// lives in the `theme` cookie; the root layout (server) reads it and renders <html class="dark"> /
// "light" / nothing (system), and "system" is resolved purely in CSS (prefers-color-scheme, see
// app/globals.css). So the first paint is right without any bootstrap script.

export const THEME_COOKIE = "theme";
export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];
export type ResolvedTheme = "light" | "dark";

/** One year. */
export const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function parseTheme(value: unknown): Theme {
  return value === "light" || value === "dark" || value === "system" ? value : "system";
}

/** Class on <html> for a theme: forced themes only; "system" leaves it to the media query. */
export function themeClass(theme: Theme): "light" | "dark" | undefined {
  return theme === "system" ? undefined : theme;
}

/** `document.cookie` assignment for a theme choice (no user data: the value is one of THEMES). */
export function themeCookie(theme: Theme): string {
  return `${THEME_COOKIE}=${theme}; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax`;
}
