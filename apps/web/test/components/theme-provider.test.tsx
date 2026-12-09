import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, useTheme } from "@/components/app/theme-provider";
import { parseTheme, themeClass, themeCookie } from "@/lib/theme";

let systemDark = false;
let listeners: (() => void)[] = [];

function clearCookie() {
  // biome-ignore lint/suspicious/noDocumentCookie: test reset
  document.cookie = "theme=; Path=/; Max-Age=0";
}

beforeEach(() => {
  systemDark = false;
  listeners = [];
  clearCookie();
  document.documentElement.className = "";
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      get matches() {
        return query.includes("dark") && systemDark;
      },
      media: query,
      addEventListener: (_: string, fn: () => void) => listeners.push(fn),
      removeEventListener: (_: string, fn: () => void) => {
        listeners = listeners.filter((l) => l !== fn);
      },
    })),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  clearCookie();
});

function Probe() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="state">{`${theme}/${resolvedTheme}`}</span>
      {(["dark", "light", "system"] as const).map((t) => (
        <button key={t} type="button" onClick={() => setTheme(t)}>
          {t}
        </button>
      ))}
    </div>
  );
}

const cls = () => document.documentElement.className;

describe("ThemeProvider", () => {
  it("setTheme swaps the <html> class immediately and persists the choice in the theme cookie", () => {
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("state").textContent).toBe("system/light");
    act(() => screen.getByText("dark").click());
    expect(cls()).toBe("dark");
    expect(document.cookie).toContain("theme=dark");
    expect(screen.getByTestId("state").textContent).toBe("dark/dark");
    act(() => screen.getByText("light").click());
    expect(cls()).toBe("light");
    expect(document.cookie).toContain("theme=light");
    act(() => screen.getByText("system").click());
    expect(cls()).toBe("");
    expect(document.cookie).toContain("theme=system");
  });

  it("starts from the server-provided theme", () => {
    render(
      <ThemeProvider initialTheme="dark">
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("state").textContent).toBe("dark/dark");
  });

  it("'system' resolves via prefers-color-scheme, including live changes (no class needed)", () => {
    systemDark = true;
    render(
      <ThemeProvider initialTheme="system">
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("state").textContent).toBe("system/dark");
    systemDark = false;
    act(() => {
      for (const l of listeners) l();
    });
    expect(screen.getByTestId("state").textContent).toBe("system/light");
    expect(cls()).toBe("");
  });

  it("theme helpers: parse, class and cookie", () => {
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("<x>")).toBe("system");
    expect(parseTheme(undefined)).toBe("system");
    expect(themeClass("system")).toBeUndefined();
    expect(themeClass("light")).toBe("light");
    expect(themeCookie("dark")).toBe("theme=dark; Path=/; Max-Age=31536000; SameSite=Lax");
  });
});
