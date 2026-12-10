import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { ThemeProvider } from "@/components/app/theme-provider";
import { TimeZoneSync } from "@/components/app/time-zone-sync";
import { Toaster } from "@/components/ui/sonner";
import { parseTheme, THEME_COOKIE, themeClass } from "@/lib/theme";
import { parseTimeZone, TIME_ZONE_COOKIE } from "@/lib/time-zone";
import { cn } from "@/lib/utils";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/newsreader/opsz-italic.css";
import "@fontsource-variable/source-sans-3/wght.css";
import "./globals.css";

// The Latin files of the two text faces every page paints with first (titles, UI text). Preloading
// them starts the download with the HTML instead of after the stylesheet is parsed, which shortens
// the `font-display: swap` window. Same files the @fontsource CSS above points at (same content
// hash), so nothing is fetched twice.
const PRELOADED_FONTS = [
  new URL("@fontsource-variable/source-sans-3/files/source-sans-3-latin-wght-normal.woff2", import.meta.url),
  new URL("@fontsource-variable/newsreader/files/newsreader-latin-opsz-normal.woff2", import.meta.url),
];

export const metadata: Metadata = {
  title: { default: "Kibako", template: "%s · Kibako" },
  description: "Structured notes your AI assistant keeps for you: people, recipes and more.",
  applicationName: "Kibako",
  // A private notebook: nothing here belongs in a search index.
  robots: { index: false, follow: false },
};

// Browser chrome follows the OS scheme (the cookie theme cannot be expressed in a static meta tag).
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f0e6" },
    { media: "(prefers-color-scheme: dark)", color: "#201b16" },
  ],
};

// Fonts are self-hosted (@fontsource-variable, bundled at build time), so builds and pages never
// fetch from a font CDN. Self-hosted fonts only (CSP and privacy).
// Theme: the `theme` cookie picks the <html> class on the server (no script, no flash); "system"
// is pure CSS (prefers-color-scheme), see lib/theme.ts and app/globals.css.
export default async function RootLayout({ children }: LayoutProps<"/">) {
  const jar = await cookies();
  const theme = parseTheme(jar.get(THEME_COOKIE)?.value);
  // The viewer's zone for clock times and day headings (lib/time-zone.ts); synced by TimeZoneSync.
  const timeZone = parseTimeZone(jar.get(TIME_ZONE_COOKIE)?.value);
  return (
    <html
      lang="en"
      className={cn("h-full font-sans antialiased", themeClass(theme))}
      suppressHydrationWarning
    >
      <head>
        {PRELOADED_FONTS.map((font) => (
          <link
            key={font.pathname}
            rel="preload"
            as="font"
            type="font/woff2"
            href={font.pathname}
            crossOrigin="anonymous"
          />
        ))}
      </head>
      <body className="flex min-h-full flex-col">
        <ThemeProvider initialTheme={theme}>
          {children}
          <Toaster position="bottom-right" />
          <TimeZoneSync serverTimeZone={timeZone} />
        </ThemeProvider>
      </body>
    </html>
  );
}
