// The one place where the plugin runs a program: the person's own Claude Code, for Kibako AI. Only on a
// computer. Node is asked for when a chat starts and never when the plugin loads, because phones have none.
import type { ChildProcess, spawn as Spawn } from "node:child_process";
import type { Addresses } from "./addresses.ts";
import type { FileBlock } from "./files.ts";

/** What this needs from the computer, so a test can be any of them. */
export interface System {
  platform: string;
  env: Record<string, string | undefined>;
  home: string;
  exists: (path: string) => boolean;
  /** The names of what is in a folder; none when there is no such folder. */
  namesIn: (folder: string) => string[];
  /** A file, or a folder with all that is in it. */
  remove: (path: string) => void;
  spawn: typeof Spawn;
}

/** Null on a phone. */
export function thisComputer(): System | null {
  if (typeof process === "undefined" || typeof require !== "function") return null;
  try {
    const { spawn } = require("node:child_process") as { spawn: typeof Spawn };
    const { readdirSync, rmSync, statSync } = require("node:fs") as typeof import("node:fs");
    const { homedir } = require("node:os") as typeof import("node:os");
    const exists = (path: string) => {
      try {
        return statSync(path).isFile();
      } catch {
        // Also a folder that may not be looked into.
        return false;
      }
    };
    const namesIn = (folder: string) => {
      try {
        return readdirSync(folder);
      } catch {
        return [];
      }
    };
    const remove = (path: string) => rmSync(path, { recursive: true, force: true });
    return { platform: process.platform, env: process.env, home: homedir(), exists, namesIn, remove, spawn };
  } catch {
    return null;
  }
}

/** A program and what always comes before its arguments. */
export interface Program {
  file: string;
  first: string[];
}

export interface Programs {
  claude: Program;
  node: string;
  /** Where programs are looked for, for what these two run in turn. */
  path: string;
}

/** Where the person says a program is; "" to look for it. */
export interface Chosen {
  claude: string;
  node: string;
}

export class NotFound extends Error {}

const isWindows = (sys: System) => sys.platform === "win32";
const joined = (sys: System, ...parts: string[]) => parts.join(isWindows(sys) ? "\\" : "/");
const separator = (sys: System) => (isWindows(sys) ? ";" : ":");

/** Windows writes it "Path", and only its own `process.env` finds it by any other case. */
const pathOf = (env: System["env"]): string =>
  env.PATH ?? Object.entries(env).find(([key]) => key.toUpperCase() === "PATH")?.[1] ?? "";

/** An app opened from the Dock or the Start menu doesn't get the terminal's PATH, so the usual places are added. */
function foldersIn(sys: System, path: string): string[] {
  const { env, home } = sys;
  const usual = isWindows(sys)
    ? [
        joined(sys, home, ".local", "bin"),
        env.APPDATA && joined(sys, env.APPDATA, "npm"),
        env.LOCALAPPDATA && joined(sys, env.LOCALAPPDATA, "Volta", "bin"),
        env.ProgramFiles && joined(sys, env.ProgramFiles, "nodejs"),
      ]
    : [
        `${home}/.local/bin`,
        `${home}/.claude/local`,
        "/opt/homebrew/bin",
        "/usr/local/bin",
        `${home}/.volta/bin`,
        `${home}/.bun/bin`,
        "/usr/bin",
      ];
  return [
    ...new Set(
      [...path.split(separator(sys)), ...usual].filter((f): f is string => f !== undefined && f !== ""),
    ),
  ];
}

/** npm's `claude.cmd` can't be started without a shell, which would read the person's words as its own. */
const BY_NPM = ["node_modules", "@anthropic-ai", "claude-code", "cli-wrapper.cjs"];

function claudeIn(sys: System, folder: string, node: string | null): Program | null {
  const file = joined(sys, folder, isWindows(sys) ? "claude.exe" : "claude");
  if (sys.exists(file)) return { file, first: [] };
  const wrapper = joined(sys, folder, ...BY_NPM);
  return isWindows(sys) && node && sys.exists(wrapper) ? { file: node, first: [wrapper] } : null;
}

interface Found {
  claude: Program | null;
  node: string | null;
  path: string;
}

function find(sys: System, chosen: Chosen, path: string): Found {
  const folders = foldersIn(sys, path);
  const nodes = folders.map((folder) => joined(sys, folder, isWindows(sys) ? "node.exe" : "node"));
  const node = chosen.node || (nodes.find(sys.exists) ?? null);
  const script = /^(.*)[\\/][^\\/]+\.(?:cmd|ps1)$/i.exec(chosen.claude)?.[1];
  const claude =
    chosen.claude !== "" && script === undefined
      ? { file: chosen.claude, first: [] }
      : (script === undefined ? folders : [script]).reduce<Program | null>(
          (known, folder) => known ?? claudeIn(sys, folder, node),
          null,
        );
  return { claude, node, path: folders.join(separator(sys)) };
}

const MARK = "__kibako__";

/** The PATH of the person's own terminal, for programs a version manager such as nvm put somewhere. */
function terminalPath(sys: System): Promise<string> {
  const shell = sys.env.SHELL;
  if (isWindows(sys) || !shell) return Promise.resolve("");
  return new Promise((done) => {
    let said = "";
    const child = sys.spawn(shell, ["-ilc", `printf '%s' "${MARK}$PATH${MARK}"`], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    // Not when the shell has ended: what its start-up files leave running can keep it from ever seeming so.
    const end = () => {
      clearTimeout(enough);
      child.kill("SIGKILL");
      const [, path = "", after] = said.split(MARK);
      done(after === undefined ? "" : path);
    };
    const enough = setTimeout(end, 8000);
    child.stdout?.setEncoding("utf8").on("data", (text: string) => {
      said += text;
      if (said.split(MARK).length > 2) end();
    });
    child.on("error", end);
    child.on("close", end);
  });
}

export async function findPrograms(sys: System, chosen: Chosen): Promise<Programs> {
  for (const [name, path] of [
    ["Claude Code", chosen.claude],
    ["Node", chosen.node],
  ] as const)
    if (path !== "" && !sys.exists(path))
      throw new NotFound(
        `${name} is not at ${path}. Change it in Kibako’s settings, or clear it to let Kibako look.`,
      );
  let found = find(sys, chosen, pathOf(sys.env));
  if (!found.claude || !found.node) {
    const more = await terminalPath(sys);
    if (more !== "") found = find(sys, chosen, more);
  }
  const { claude, node, path } = found;
  if (!claude)
    throw new NotFound(
      "Claude Code was not found on this computer. Install it, or say where it is in Kibako’s settings.",
    );
  if (!node)
    throw new NotFound(
      "Node was not found on this computer. Kibako’s note tools need it. Install it, or say where it is in Kibako’s settings.",
    );
  return { claude, node, path };
}

/** One that can answer, as Claude Code names it. */
export interface Model {
  id: string;
  /** "Sonnet 5.6" */
  name: string;
  /** "Most efficient for simpler tasks" */
  about: string;
}

/** Until Claude Code has said which ones the person's account has. */
export const USUAL_MODELS: readonly Model[] = [
  { id: "sonnet", name: "Sonnet", about: "" },
  { id: "opus", name: "Opus", about: "" },
  { id: "fable", name: "Fable", about: "" },
  { id: "haiku", name: "Haiku", about: "" },
];
export const USUAL_MODEL = "sonnet";

/** An argument of a program: never one of its options. */
const MODEL_ID = /^[a-z0-9][\w.:[\]-]*$/i;
export const modelOf = (kept: unknown): string =>
  typeof kept === "string" && MODEL_ID.test(kept) ? kept : USUAL_MODEL;

const wordsIn = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** From Claude Code, or from what was kept of that; null for anything that is not such a list. */
export function modelsOf(kept: unknown): Model[] | null {
  if (!Array.isArray(kept)) return null;
  const models = kept.flatMap((one: Record<string, unknown> | null) => {
    const { id, name, about } = one ?? {};
    return typeof id === "string" && MODEL_ID.test(id)
      ? [{ id, name: wordsIn(name) || id, about: wordsIn(about) }]
      : [];
  });
  return models.length > 0 ? models : null;
}

/** What Claude Code says of itself when it starts. */
export interface Abilities {
  models: Model[] | null;
  commands: string[];
}

/** It writes a model as { value: "opus", displayName: "Opus", description: "Opus 5.6 · For complex work" }. */
export function abilitiesOf(said: unknown): Abilities {
  const { models, commands } = (said ?? {}) as { models?: unknown; commands?: unknown };
  const list = (of: unknown) => (Array.isArray(of) ? (of as (Record<string, unknown> | null)[]) : []);
  return {
    models: modelsOf(
      list(models).map((model) => {
        const shown = wordsIn(model?.displayName);
        const [first = "", ...rest] = wordsIn(model?.description).split(" · ");
        const about = rest.join(" · ");
        if (about === "") return { id: model?.value, name: shown, about: first };
        // "Default" is one of the others, and says which.
        return first.toLowerCase().startsWith(shown.toLowerCase())
          ? { id: model?.value, name: first, about }
          : { id: model?.value, name: shown.replace(/\s*\(.*\)$/, ""), about: `${first} · ${about}` };
      }),
    ),
    commands: list(commands).map((command) => wordsIn(command?.name)),
  };
}

/** The assistant's name on what it suggests. */
const NAME = "Claude";

/** What the person can let the assistant do in one chat, beside what it always can. */
export interface Powers {
  /** Search the web, and open pages that it was given the address of. */
  web: boolean;
  /** Start others that each look into a part of the question. */
  subagents: boolean;
}
export const NO_POWERS: Powers = { web: false, subagents: false };

/** What a chat runs on. */
export interface Place {
  server: string;
  vault: string;
  /** Null when it has only notes with a type; otherwise the folders whose other notes it doesn't get. */
  allNotesBut: readonly string[] | null;
  /** The person lets it change what is in their notes without asking. */
  direct: boolean;
  instructions: string;
  powers: Powers;
  /** The pages that may be opened in this chat. */
  addresses: Addresses;
  /** For its subagents. */
  instructionsForSubagents: string;
  model: string;
  /** Where it runs. Not the vault itself, or its chats would be among those that `claude --resume` lists there. */
  folder: string;
  /** By which Claude Code keeps a record of the chat; null for none. */
  session: string | null;
  /** What Claude Code calls a chat that it keeps no record of: it still writes down what its subagents were for. */
  unkept: (session: string) => void;
}

/** It is part of a path that can be removed. */
const SESSION = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Claude Code's own records of a chat: a file, and a folder for answers of tools that were too long for it. */
function recordsOf(sys: System, session: string): string[] {
  if (!SESSION.test(session)) return [];
  const all = joined(sys, sys.env.CLAUDE_CONFIG_DIR || joined(sys, sys.home, ".claude"), "projects");
  // By its name and not by the folder it should be in, whose name is Claude Code's to choose.
  return sys.namesIn(all).flatMap((project) =>
    sys
      .namesIn(joined(sys, all, project))
      .filter((name) => name === `${session}.jsonl` || name === session)
      .map((name) => joined(sys, all, project, name)),
  );
}
/** Whether a chat can be gone on with. Claude Code removes its records after a month. */
export const hasRecord = (sys: System, session: string): boolean =>
  recordsOf(sys, session).some((path) => path.endsWith(".jsonl"));
export function removeRecord(sys: System, session: string): void {
  for (const path of recordsOf(sys, session)) sys.remove(path);
}

const WEB = ["WebSearch", "WebFetch"];
/**
 * Only Kibako's own tools, which add to notes and leave every other change to the person unless they said
 * otherwise in the settings: no commands, no files, and none of the person's other servers, settings or skills. The web and subagents only in a chat in which
 * the person turned them on; each page and each subagent is asked for then, and `connect` answers.
 */
export const argumentsFor = (
  node: string,
  {
    server,
    vault,
    allNotesBut,
    direct,
    instructions,
    powers,
    instructionsForSubagents,
    model,
    session,
  }: Place,
  goesOn = false,
): string[] => [
  "-p",
  ...["--input-format", "stream-json", "--output-format", "stream-json"],
  ...["--include-partial-messages", "--verbose"],
  "--restricted",
  ...["--tools", [...(powers.web ? WEB : []), ...(powers.subagents ? ["Agent"] : [])].join(",")],
  "--strict-mcp-config",
  ...[
    "--mcp-config",
    JSON.stringify({
      mcpServers: {
        kibako: {
          command: node,
          args: [
            ...[server, vault, NAME],
            ...(direct ? ["--direct"] : []),
            // Last: every name after it is a folder.
            ...(allNotesBut ? ["--all-notes", ...allNotesBut] : []),
          ],
        },
      },
    }),
  ],
  ...["--allowedTools", ["mcp__kibako", ...(powers.web ? ["WebSearch"] : [])].join(",")],
  ...(powers.web || powers.subagents
    ? [
        ...["--permission-prompts", "host", "--permission-prompt-tool", "stdio"],
        // Or it opens pages of some sites, and starts other kinds of subagents, without asking.
        ...["--settings", JSON.stringify({ permissions: { ask: ["WebFetch", "Agent"] } })],
      ]
    : ["--permission-prompts", "none"]),
  ...(powers.subagents
    ? [
        "--agents",
        JSON.stringify({
          helper: {
            description: "Looks into one part of a large question and reports back. Changes nothing.",
            prompt: instructionsForSubagents,
            tools: [
              ...["search_notes", "read_note", "list_types"].map((tool) => `mcp__kibako__${tool}`),
              ...(powers.web ? WEB : []),
            ],
          },
        }),
      ]
    : []),
  ...(session === null ? ["--no-session-persistence"] : [goesOn ? "--resume" : "--session-id", session]),
  ...["--model", model],
  ...["--system-prompt", instructions],
  // Or a chat that is gone on with keeps the instructions of the Kibako it was begun with.
  ...(session === null ? [] : ["--system-prompt-snapshot", "off"]),
];

/** For the assistant. */
const NOT_GIVEN =
  "Kibako opens only an address that a search in this chat found, or that the user wrote or attached in a text, Word, Excel or PowerPoint file. Search for the page, or ask the user to paste its address.";
const NOT_A_HELPER = 'Kibako starts only subagents of the type "helper".';
/** Nothing came of what was asked for: no site heard of it, and nothing was started. */
export const isRefused = (result: string): boolean => result === NOT_GIVEN || result === NOT_A_HELPER;

/** A line of Kibako's own among those of Claude Code: a page is opened at another address than was asked for. */
export const OPENED_AS = "kibako_opened_as";

/** One line of what Claude Code writes. */
export type Line = { type: string } & Record<string, unknown>;

export interface Connection {
  /** As words, whatever they begin with, after the files that they are about. */
  send: (text: string, files: readonly FileBlock[]) => void;
  /** One of Claude Code's own commands. */
  run: (command: string, more: string) => void;
  /** Ends the reply that is being written, not the chat. */
  stop: () => void;
  /** From the next question on. */
  use: (model: string) => void;
  close: () => void;
}

export interface Listener {
  line: (line: Line) => void;
  /** It ended by itself, with what it last said about that. */
  gone: (why: string) => void;
}

export function connect(
  sys: System,
  { claude, node, path }: Programs,
  place: Place,
  to: Listener,
): Connection {
  const goesOn = place.session !== null && hasRecord(sys, place.session);
  const child: ChildProcess = sys.spawn(
    claude.file,
    [...claude.first, ...argumentsFor(node, place, goesOn)],
    {
      cwd: place.folder,
      // What Claude Code remembers about work in this folder is not about these notes.
      env: {
        ...sys.env,
        PATH: path,
        CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
        // Or it reads any file that is written with an @ before it, also inside the note that goes along.
        CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
        // Or it can answer before its subagents have.
        CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  let open = true;
  let rest = "";
  let complaint = "";
  const { powers, addresses } = place;
  let unkept = "";
  const removeUnkept = () => {
    if (unkept !== "") removeRecord(sys, unkept);
  };
  const end = (why: string) => {
    if (!open) return;
    open = false;
    to.gone(why);
  };
  child.stdout?.setEncoding("utf8").on("data", (text: string) => {
    const lines = (rest + text).split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) {
      if (!open) return;
      if (!line.startsWith("{")) continue;
      let read: Line;
      try {
        read = JSON.parse(line) as Line;
      } catch {
        continue;
      }
      if (read.type === "control_request") {
        answer(read);
        continue;
      }
      if (place.session === null && typeof read.session_id === "string" && read.session_id !== unkept) {
        unkept = read.session_id;
        place.unkept(unkept);
      }
      if (read.type === "result") removeUnkept();
      if (powers.web) addresses.read(read);
      to.line(read);
    }
  });
  child.stderr?.setEncoding("utf8").on("data", (text: string) => {
    complaint = (complaint + text).slice(-2000);
  });
  // Written to after it ended: `close` says so already.
  child.stdin?.on("error", () => {});
  child.on("error", (error) => end(error.message));
  child.on("close", () => {
    removeUnkept();
    end(complaint.trim());
  });
  const write = (line: object) => {
    if (open) child.stdin?.write(`${JSON.stringify(line)}\n`);
  };
  /** Whether a tool may be used that isn't allowed by itself: only to open a page or to start a subagent. */
  const answer = ({ request_id, request }: Line) => {
    const { tool_name, input = {} } = (request ?? {}) as {
      tool_name?: string;
      input?: { url?: unknown; subagent_type?: unknown };
    };
    const url = powers.web && tool_name === "WebFetch" ? addresses.given(input.url) : null;
    const isHelper = powers.subagents && tool_name === "Agent" && input.subagent_type === "helper";
    const response =
      url !== null
        ? { behavior: "allow", updatedInput: { ...input, url } }
        : isHelper
          ? { behavior: "allow", updatedInput: input }
          : { behavior: "deny", message: tool_name === "Agent" ? NOT_A_HELPER : NOT_GIVEN };
    // What the person sees is the one that is really opened.
    if (url !== null && url !== input.url) to.line({ type: OPENED_AS, asked: input.url, url });
    write({ type: "control_response", response: { subtype: "success", request_id, response } });
  };
  let asked = 0;
  const control = (what: string, request: object) => {
    asked += 1;
    write({ type: "control_request", request_id: `${what}-${asked}`, request });
  };
  const say = (content: string | object[]) => write({ type: "user", message: { role: "user", content } });
  // What it can do here, which it says at once and without asking a model.
  control("start", { subtype: "initialize" });
  return {
    // Words that begin with a slash are a command only when the slash is the very first character.
    send: (text, files) => {
      const words = text.startsWith("/") ? ` ${text}` : text;
      say(files.length > 0 ? [...files, { type: "text", text: words }] : words);
    },
    run: (command, more) => say(`/${command} ${more}`.trim()),
    stop: () => control("stop", { subtype: "interrupt" }),
    use: (model) => control("model", { subtype: "set_model", model }),
    close: () => {
      open = false;
      // It ends by itself, and its server with it, once there is nothing more to read.
      child.stdin?.end();
      const late = setTimeout(() => {
        if (child.exitCode !== null || child.pid === undefined) return;
        // Windows ends only the program itself, not what it started.
        if (isWindows(sys))
          sys.spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
        else child.kill();
      }, 3000);
      child.on("close", () => clearTimeout(late));
    },
  };
}
