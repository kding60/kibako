// An Obsidian of its own for the pictures, with its own settings folder: the person's Obsidian and vaults
// are never touched, and only the process started here is stopped.
import { type ChildProcess, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { chromium, type Page } from "playwright-core";
import { NOW } from "./vault.ts";

const APP = process.env.OBSIDIAN ?? "/Applications/Obsidian.app/Contents/MacOS/Obsidian";
const VAULT_ID = "b".repeat(16);

export interface Obsidian {
  page: Page;
  close: () => Promise<void>;
}

async function until<T>(what: string, find: () => T | undefined | false): Promise<T> {
  for (let i = 0; i < 150; i++) {
    const found = find();
    if (found) return found;
    await wait(200);
  }
  throw new Error(`Obsidian did not get as far as ${what}`);
}

/** Obsidian updates itself with an .asar beside its settings: use the newest one this computer has. */
function newestVersion(profile: string): void {
  const own = join(homedir(), "Library/Application Support/obsidian");
  if (!existsSync(own)) return;
  const newest = readdirSync(own)
    .filter((f) => /^obsidian-[\d.]+\.asar$/.test(f))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .at(-1);
  if (newest) copyFileSync(join(own, newest), join(profile, newest));
}

export async function openObsidian(vault: string, profile: string): Promise<Obsidian> {
  if (!existsSync(APP)) throw new Error(`No Obsidian at ${APP}; set OBSIDIAN to its program`);
  mkdirSync(profile, { recursive: true });
  newestVersion(profile);
  writeFileSync(
    join(profile, "obsidian.json"),
    JSON.stringify({
      vaults: { [VAULT_ID]: { path: vault, ts: Date.now(), open: true } },
      updateDisabled: true,
    }),
  );
  const child = spawn(APP, [`--user-data-dir=${profile}`, "--remote-debugging-port=0"], { stdio: "ignore" });
  try {
    return { page: await vaultPage(child, profile), close: () => stop(child) };
  } catch (e) {
    await stop(child);
    throw e;
  }
}

async function vaultPage(child: ChildProcess, profile: string): Promise<Page> {
  const portFile = join(profile, "DevToolsActivePort");
  const port = await until("opening its port", () => {
    if (child.exitCode !== null) throw new Error("Obsidian stopped as soon as it was started");
    return existsSync(portFile) && readFileSync(portFile, "utf8").split("\n")[0];
  });
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const page = await until("opening the vault", () =>
    browser
      .contexts()
      .flatMap((c) => c.pages())
      .find((p) => p.url().startsWith("app://obsidian.md/index.html")),
  );
  page.setDefaultTimeout(8000);
  await page.waitForLoadState();
  // The clock of the pictures, and yes to "do you trust this vault's plugins?". Both need a fresh start.
  await page.addInitScript((shift) => {
    const Real = Date;
    const Shifted = function (this: unknown, ...args: []) {
      if (!new.target) return new Real(Real.now() + shift).toString();
      return Reflect.construct(Real, args.length > 0 ? args : [Real.now() + shift], new.target);
    } as unknown as DateConstructor;
    Object.setPrototypeOf(Shifted, Real);
    Object.defineProperty(Shifted, "prototype", { value: Real.prototype });
    Shifted.now = () => Real.now() + shift;
    window.Date = Shifted;
  }, NOW.getTime() - Date.now());
  await page.evaluate((id) => localStorage.setItem(`enable-plugin-${id}`, "true"), VAULT_ID);
  await page.reload();
  await page.locator('[data-type="kibako-home"] h1').waitFor({ timeout: 30_000 });
  return page;
}

async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((resolve) => child.once("exit", resolve));
  child.kill();
  if ((await Promise.race([gone.then(() => true), wait(5000)])) !== true) child.kill("SIGKILL");
}
