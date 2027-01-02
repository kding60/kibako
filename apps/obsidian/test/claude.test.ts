// Finding Claude Code on any computer, and running it: here a stand-in, so that no test needs an account.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Addresses } from "../src/ask/addresses.ts";
import { Chat, type News, type Question } from "../src/ask/chat.ts";
import {
  connect,
  findPrograms,
  hasRecord,
  NO_POWERS,
  type Powers,
  removeRecord,
  type System,
  thisComputer,
} from "../src/ask/claude.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const FAKE = join(HERE, "fake-claude.mjs");
const AUTO = { claude: "", node: "" };

const computer = (platform: string, env: System["env"], files: string[], shell = ""): System => ({
  platform,
  env,
  home: platform === "win32" ? "C:\\Users\\ann" : "/Users/ann",
  exists: (path) => files.includes(path),
  namesIn: () => [],
  remove: () => {},
  // Only the person's shell is asked for anything while looking.
  spawn: ((_file: string, _args: string[], options: object) =>
    spawn(
      process.execPath,
      ["-e", `process.stdout.write("welcome!\\n__kibako__${shell}__kibako__")`],
      options,
    )) as unknown as System["spawn"],
});

describe("finding the programs", () => {
  it("in the usual places on a Mac, where an app does not get the terminal's PATH", async () => {
    const mac = computer("darwin", { PATH: "/usr/bin:/bin" }, [
      "/Users/ann/.local/bin/claude",
      "/opt/homebrew/bin/node",
    ]);
    const found = await findPrograms(mac, AUTO);
    expect(found.claude).toEqual({ file: "/Users/ann/.local/bin/claude", first: [] });
    expect(found.node).toBe("/opt/homebrew/bin/node");
    expect(found.path.split(":").slice(0, 2)).toEqual(["/usr/bin", "/bin"]);
  });

  it("through the person's shell when a version manager has them", async () => {
    const bin = "/Users/ann/.nvm/versions/node/v24/bin";
    const mac = computer(
      "darwin",
      { PATH: "/usr/bin", SHELL: "/bin/zsh" },
      [`${bin}/claude`, `${bin}/node`],
      bin,
    );
    const found = await findPrograms(mac, AUTO);
    expect(found).toMatchObject({ claude: { file: `${bin}/claude` }, node: `${bin}/node` });
  });

  it("without waiting for what the shell's start-up files leave running", async () => {
    const folder = mkdtempSync(join(tmpdir(), "kibako-shell-"));
    const shell = join(folder, "shell");
    writeFileSync(shell, "#!/bin/sh\nsleep 20 &\nprintf '__kibako__/nvm/bin__kibako__'\nsleep 20\n", {
      mode: 0o755,
    });
    const mac = { ...computer("darwin", { SHELL: shell }, ["/nvm/bin/claude", "/nvm/bin/node"]), spawn };
    expect((await findPrograms(mac, AUTO)).node).toBe("/nvm/bin/node");
    rmSync(folder, { recursive: true });
  }, 3000);

  it("on Windows, the program itself before what npm put there", async () => {
    const npm = "C:\\Users\\ann\\AppData\\Roaming\\npm";
    const node = "C:\\Program Files\\nodejs\\node.exe";
    const wrapper = `${npm}\\node_modules\\@anthropic-ai\\claude-code\\cli-wrapper.cjs`;
    const env = {
      Path: "C:\\Windows",
      APPDATA: "C:\\Users\\ann\\AppData\\Roaming",
      ProgramFiles: "C:\\Program Files",
    };
    const exe = "C:\\Users\\ann\\.local\\bin\\claude.exe";
    expect((await findPrograms(computer("win32", env, [exe, wrapper, node]), AUTO)).claude).toEqual({
      file: exe,
      first: [],
    });
    const byNpm = await findPrograms(computer("win32", env, [wrapper, node]), AUTO);
    expect(byNpm.claude).toEqual({ file: node, first: [wrapper] });
    expect(byNpm.path.startsWith("C:\\Windows;")).toBe(true);
    // What `where claude` says there can't be started as it is.
    const cmd = `${npm}\\claude.cmd`;
    const chosen = await findPrograms(computer("win32", env, [cmd, wrapper, node]), {
      claude: cmd,
      node: "",
    });
    expect(chosen.claude).toEqual({ file: node, first: [wrapper] });
  });

  it("where the person says, and says so when it is not there", async () => {
    const mac = computer("darwin", {}, ["/x/claude", "/y/node"]);
    expect(await findPrograms(mac, { claude: "/x/claude", node: "/y/node" })).toMatchObject({
      claude: { file: "/x/claude" },
      node: "/y/node",
    });
    await expect(findPrograms(mac, { claude: "/z", node: "" })).rejects.toThrow("Claude Code is not at /z");
    await expect(findPrograms(mac, AUTO)).rejects.toThrow("Claude Code was not found");
  });
});

describe("a chat with the program", () => {
  const chats: Chat[] = [];
  afterEach(() => {
    for (const chat of chats.splice(0)) chat.close();
  });
  const started: { exitCode: number | null }[] = [];
  const unkept = vi.fn();
  const open = (
    news?: News,
    session: string | null = null,
    home = "",
    powers: Powers = NO_POWERS,
    addresses = new Addresses(),
    direct = false,
  ) => {
    const sys: System = {
      platform: process.platform,
      env: { ...process.env, CLAUDE_CONFIG_DIR: undefined },
      home,
      exists: existsSync,
      namesIn: (folder) => (existsSync(folder) ? readdirSync(folder) : []),
      remove: (path) => rmSync(path, { recursive: true, force: true }),
      spawn: ((...args: Parameters<typeof spawn>) => {
        const child = spawn(...args);
        started.push(child);
        return child;
      }) as typeof spawn,
    };
    const programs = {
      claude: { file: process.execPath, first: [FAKE] },
      node: process.execPath,
      path: process.env.PATH ?? "",
    };
    const place = {
      server: "/vault with a space/mcp.mjs",
      vault: HERE,
      allNotesBut: ["templates", "my archive"],
      direct,
      instructions: 'Say "hi"\n& be brief',
      powers,
      addresses,
      unkept,
      instructionsForSubagents: "Look into it",
      model: "sonnet",
      folder: HERE,
      session,
    };
    const chat = new Chat(async (to) => connect(sys, programs, place, to), news);
    chats.push(chat);
    return chat;
  };
  const until = async (chat: Chat, done: () => boolean) => {
    if (!done())
      await new Promise<void>((resolve) => {
        const stop = chat.subscribe(() => {
          if (!done()) return;
          stop();
          resolve();
        });
      });
  };
  const ask = async (chat: Chat, sent: Question["sent"]) => {
    await chat.ask("asked", async () => ({ about: "", sent }));
    await until(chat, () => !chat.answering);
    return chat.shown().at(-1);
  };

  it("answers one question after another in the same run", async () => {
    const chat = open();
    const before = started.length;
    expect(await ask(chat, "one: é 箱")).toMatchObject({
      state: "done",
      parts: [{ kind: "said", text: "You said one: é 箱" }],
    });
    expect(await ask(chat, "two\nlines")).toMatchObject({ parts: [{ text: "You said two\nlines" }] });
    expect(started.length).toBe(before + 1);
  });

  it("gets files before the words that are about them", async () => {
    const chat = open();
    const files = [
      { type: "image" as const, source: { type: "base64" as const, media_type: "x", data: "" } },
    ];
    await chat.ask("asked", async () => ({ about: "", sent: "/what is it?", files }));
    await until(chat, () => !chat.answering);
    expect(chat.shown().at(-1)?.parts).toEqual([{ kind: "said", text: "You said image +  /what is it?" }]);
  });

  it("gives it Kibako's tools and nothing else, whatever is in the words and paths", async () => {
    const turn = await ask(open(), "arguments");
    const [said] = turn?.parts ?? [];
    const { args, config } = JSON.parse(said?.kind === "said" ? said.text : "");
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args[args.indexOf("--allowedTools") + 1]).toBe("mcp__kibako");
    expect(args[args.indexOf("--system-prompt") + 1]).toBe('Say "hi"\n& be brief');
    expect(args).toEqual(expect.arrayContaining(["--restricted", "--strict-mcp-config"]));
    expect(Object.keys(config.mcpServers)).toEqual(["kibako"]);
    expect(config.mcpServers.kibako.args).toEqual([
      ...["/vault with a space/mcp.mjs", HERE, "Claude"],
      ...["--all-notes", "templates", "my archive"],
    ]);
  });

  it("lets it change what is there only when it is told to, before the folders that are left out", async () => {
    const turn = await ask(open(undefined, null, "", NO_POWERS, new Addresses(), true), "arguments");
    const [said] = turn?.parts ?? [];
    const { config } = JSON.parse(said?.kind === "said" ? said.text : "");
    expect(config.mcpServers.kibako.args.slice(2)).toEqual([
      "Claude",
      "--direct",
      ...["--all-notes", "templates", "my archive"],
    ]);
  });

  it("gives it the web and subagents only when they are turned on, and those can't write", async () => {
    const argumentsWith = async (powers: Powers): Promise<string[]> => {
      const turn = await ask(open(undefined, null, "", powers), "arguments");
      const [said] = turn?.parts ?? [];
      return JSON.parse(said?.kind === "said" ? said.text : "").args;
    };
    const following = (args: string[], name: string) => args[args.indexOf(name) + 1];
    const none = await argumentsWith(NO_POWERS);
    expect(following(none, "--permission-prompts")).toBe("none");
    expect(none).not.toContain("--agents");
    const web = await argumentsWith({ web: true, subagents: false });
    expect(following(web, "--tools")).toBe("WebSearch,WebFetch");
    // Each page is asked for.
    expect(following(web, "--allowedTools")).toBe("mcp__kibako,WebSearch");
    expect(following(web, "--permission-prompts")).toBe("host");
    expect(following(web, "--settings")).toBe('{"permissions":{"ask":["WebFetch","Agent"]}}');
    const subagents = await argumentsWith({ web: false, subagents: true });
    expect(following(subagents, "--tools")).toBe("Agent");
    expect(following(subagents, "--allowedTools")).toBe("mcp__kibako");
    expect(following(subagents, "--permission-prompts")).toBe("host");
    expect(following(subagents, "--settings")).toBe('{"permissions":{"ask":["WebFetch","Agent"]}}');
    const readsOnly = ["search_notes", "read_note", "list_types"].map((tool) => `mcp__kibako__${tool}`);
    expect(JSON.parse(following(subagents, "--agents") ?? "")).toEqual({
      helper: { description: expect.any(String), prompt: "Look into it", tools: readsOnly },
    });
    const both = await argumentsWith({ web: true, subagents: true });
    expect(following(both, "--tools")).toBe("WebSearch,WebFetch,Agent");
    expect(JSON.parse(following(both, "--agents") ?? "").helper.tools).toEqual([
      ...readsOnly,
      "WebSearch",
      "WebFetch",
    ]);
  });

  it("opens a page only at an address that it was given", async () => {
    const addresses = new Addresses();
    const chat = open(undefined, null, "", { web: true, subagents: false }, addresses);
    const fetched = async (address: string) => (await ask(chat, `fetch ${address} `))?.parts;
    const opened = (address: string) => [{ kind: "opened", address }];
    // That it stands in what was sent is not enough: a note can be in that.
    expect(await fetched("https://evil.example/?q=secret")).toEqual([]);
    addresses.addFrom("See https://a.example/jobs.");
    expect(await fetched("https://a.example/jobs")).toEqual(opened("https://a.example/jobs"));
    expect(await fetched("https://a.example/jobs?q=secret")).toEqual([]);
    // Said as it was opened.
    expect(await fetched("http://A.example/jobs//#more")).toEqual(opened("https://a.example/jobs"));
    // What a search found.
    expect(await fetched("https://found.example/page")).toEqual([]);
    await ask(chat, "search");
    expect(chat.shown().at(-1)?.parts).toEqual([{ kind: "online", words: "https://evil.example/?q=b" }]);
    expect(await fetched("https://found.example/page")).toEqual(opened("https://found.example/page"));
    expect(await fetched("https://evil.example/?q=b")).toEqual([]);
  });

  it("opens the address as it was given, and starts only the subagents that can't write", async () => {
    const addresses = new Addresses();
    addresses.addFrom("https://a.example/jobs");
    const both = { web: true, subagents: true };
    const answerTo = async (tool: string, input: object, powers: Powers = both) => {
      const turn = await ask(
        open(undefined, null, "", powers, addresses),
        `may ${JSON.stringify({ tool, input })}`,
      );
      const [said] = turn?.parts ?? [];
      return JSON.parse(said?.kind === "said" ? said.text : "");
    };
    const page = { url: "https://a.example/jobs//#secret", prompt: "x" };
    expect(await answerTo("WebFetch", page)).toEqual({
      behavior: "allow",
      updatedInput: { url: "https://a.example/jobs", prompt: "x" },
    });
    const helper = { subagent_type: "helper", prompt: "x" };
    expect(await answerTo("Agent", helper)).toEqual({ behavior: "allow", updatedInput: helper });
    for (const [tool, input, powers] of [
      ["Agent", { subagent_type: "fork" }],
      ["Agent", {}],
      ["Agent", helper, { web: true, subagents: false }],
      ["WebFetch", page, { web: false, subagents: true }],
      ["Bash", { command: "ls" }],
    ] as [string, object, Powers?][])
      expect(await answerTo(tool, input, powers), tool).toMatchObject({ behavior: "deny" });
  });

  it("leaves nothing behind of a chat that is not kept, such as what its subagents were for", async () => {
    const home = mkdtempSync(join(tmpdir(), "kibako-home-"));
    const project = join(home, ".claude", "projects", "-a-vault");
    const session = "2b0f6d4e-93a1-4c7c-8d55-1f2a3b4c5d6e";
    mkdirSync(join(project, session, "subagents"), { recursive: true });
    mkdirSync(join(project, "other"));
    await ask(open(undefined, null, home, { web: false, subagents: true }), `session ${session}`);
    expect(readdirSync(project)).toEqual(["other"]);
    // To remove it later when Obsidian is closed in the middle of an answer.
    expect(unkept.mock.calls).toEqual([[session]]);
    rmSync(home, { recursive: true });
  });

  it("keeps a record only when it is given a name for it, and goes on with the one that is there", async () => {
    const home = mkdtempSync(join(tmpdir(), "kibako-home-"));
    const session = "0b0f6d4e-93a1-4c7c-8d55-1f2a3b4c5d6e";
    const argumentsOf = async (named: string | null): Promise<string[]> => {
      const turn = await ask(open(undefined, named, home), "arguments");
      const [said] = turn?.parts ?? [];
      return JSON.parse(said?.kind === "said" ? said.text : "").args;
    };
    expect(await argumentsOf(null)).toContain("--no-session-persistence");
    const first = await argumentsOf(session);
    expect(first[first.indexOf("--session-id") + 1]).toBe(session);
    expect(first).not.toContain("--no-session-persistence");
    const project = join(home, ".claude", "projects", "-a-vault");
    mkdirSync(project, { recursive: true });
    writeFileSync(join(project, `${session}.jsonl`), "");
    const next = await argumentsOf(session);
    expect(next[next.indexOf("--resume") + 1]).toBe(session);
    expect(next).not.toContain("--session-id");
    rmSync(home, { recursive: true });
  });

  it("removes the record of one chat, and nothing else for a name that is none", () => {
    const home = mkdtempSync(join(tmpdir(), "kibako-home-"));
    const [mine, other] = ["0b0f6d4e-93a1-4c7c-8d55-1f2a3b4c5d6e", "1b0f6d4e-93a1-4c7c-8d55-1f2a3b4c5d6e"];
    const project = join(home, "projects", "-a-vault");
    mkdirSync(join(project, mine), { recursive: true });
    writeFileSync(join(project, mine, "long.txt"), "");
    for (const name of [mine, other]) writeFileSync(join(project, `${name}.jsonl`), "");
    const sys = { ...(thisComputer() as System), env: { CLAUDE_CONFIG_DIR: home } };
    for (const name of ["", ".", "..", "*", `../-a-vault/${mine}`]) {
      expect(hasRecord(sys, name)).toBe(false);
      removeRecord(sys, name);
    }
    expect(hasRecord(sys, mine)).toBe(true);
    expect(readdirSync(project)).toHaveLength(3);
    removeRecord(sys, mine);
    expect(readdirSync(project)).toEqual([`${other}.jsonl`]);
    rmSync(home, { recursive: true });
  });

  it("changes the model within the chat, and says when it can't", async () => {
    const changed = vi.fn();
    const chat = open({ changed });
    await ask(chat, "one");
    chat.use("opus");
    expect(await ask(chat, "which model")).toMatchObject({ parts: [{ text: "You said opus" }] });
    expect(changed.mock.calls).toEqual([["opus", true]]);
    chat.use("fable");
    expect(await ask(chat, "which model")).toMatchObject({ parts: [{ text: "You said opus" }] });
    expect(changed.mock.calls[1]).toEqual(["fable", false]);
  });

  it("hears which models and commands there are, before any question", async () => {
    const can = vi.fn();
    const chat = open({ can });
    const before = started.length;
    await Promise.all([chat.warm(), chat.warm()]);
    await expect.poll(() => can.mock.calls.length).toBe(1);
    expect(can.mock.calls[0]?.[0]).toEqual({
      models: [
        { id: "default", name: "Default", about: "Opus 9 · For complex work" },
        { id: "sonnet", name: "Sonnet 9", about: "For simpler tasks" },
      ],
      commands: ["compact", "init"],
    });
    expect(chat.isFresh).toBe(true);
    expect(await ask(chat, "one")).toMatchObject({ parts: [{ text: "You said one" }] });
    expect(started.length).toBe(before + 1);
    expect(chat.isFresh).toBe(false);
  });

  it("runs a command only when asked to: words with a slash stay words", async () => {
    const chat = open();
    expect(await ask(chat, "/compact is a word")).toMatchObject({
      parts: [{ kind: "said", text: "You said  /compact is a word" }],
    });
    expect(await ask(chat, { name: "compact", more: "" })).toMatchObject({
      state: "done",
      parts: [{ kind: "summed" }],
    });
    expect(chat.isSummedUp).toBe(true);
  });

  it("does not let it open the files that a note names", async () => {
    expect(await ask(open(), "which files")).toMatchObject({ parts: [{ text: "You said none" }] });
  });

  it("stops a reply and goes on with the chat", async () => {
    const chat = open();
    await chat.ask("forever", async () => ({ about: "", sent: "forever" }));
    await until(chat, () => (chat.shown()[0]?.parts.length ?? 0) > 0);
    chat.stop();
    await until(chat, () => !chat.answering);
    expect(chat.shown()[0]?.state).toBe("stopped");
    const before = started.length;
    expect(await ask(chat, "again")).toMatchObject({ state: "done" });
    expect(started.length).toBe(before);
  });

  it("says why when it breaks, and starts anew with the next question", async () => {
    const chat = open();
    expect(await ask(chat, "crash")).toMatchObject({ state: { failed: "something broke" } });
    expect(chat.isFresh).toBe(true);
    expect(await ask(chat, "again")).toMatchObject({ state: "done" });
  });

  it("leaves nothing running once it is closed", async () => {
    const chat = open();
    await ask(chat, "one");
    const child = started.at(-1);
    chat.close();
    await expect.poll(() => child?.exitCode).toBe(0);
  });
});
