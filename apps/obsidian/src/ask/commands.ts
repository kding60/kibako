// What "/" in the box offers: the type's own buttons, what the panel does itself, and the few commands of Claude
// Code that mean something here. Its others are for code, and need tools that the panel doesn't give it.
import type { Starter } from "@core/vault";
import type { Model, Powers } from "./claude.ts";

export type Command = { name: string; does: string } & (
  | { kind: "say"; starter: Starter }
  | { kind: "new" }
  /** The chats that were had before. */
  | { kind: "history" }
  /** Goes on to the models. */
  | { kind: "model" }
  /** Turns it on or off in this chat. */
  | { kind: "power"; power: keyof Powers; isOn: boolean }
  | { kind: "use"; model: Model; now: boolean }
  /** Claude Code's. */
  | { kind: "run" }
);

const OF_CLAUDE_CODE = [
  { name: "compact", does: "Sum up a long chat to make room", inChat: true },
  { name: "context", does: "See how full this chat is", inChat: true },
  { name: "usage", does: "See how much of your Claude plan is used", inChat: false },
];

/** "/compact keep the dates" as Claude Code's command and what goes with it; null when it is only text. */
export function commandIn(text: string): { name: string; more: string } | null {
  const [, name = "", more = ""] = /^\/([a-z]+)(?:\s+([\s\S]+))?$/.exec(text.trim()) ?? [];
  return OF_CLAUDE_CODE.some((c) => c.name === name) ? { name, more } : null;
}

/** What a command says for a person here: the rest is advice for writing code with it, and a list of tools. */
export const answerTo = (command: string, said: string): string =>
  command === "usage" || command === "context"
    ? (said.split(/\n+(?:What's contributing|### MCP Tools)/)[0] ?? said)
    : said;

export interface Offer {
  starters: readonly Starter[];
  models: readonly Model[];
  model: string;
  /** What this Claude Code has; null when it hasn't said yet. */
  commands: readonly string[] | null;
  hasChat: boolean;
  powers: Powers;
}

const nameOf = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");

export function commandsFor(offer: Offer): Command[] {
  const { starters, commands, hasChat, powers } = offer;
  const own: Command[] = [
    ...(hasChat ? [{ kind: "new", name: "new", does: "Start a new chat" } as const] : []),
    { kind: "history", name: "history", does: "Go back to an earlier chat" },
    { kind: "model", name: "model", does: "Choose which Claude answers" },
    {
      kind: "power",
      name: "web",
      does: powers.web ? "Turn off web access" : "Let Claude search the web",
      power: "web",
      isOn: powers.web,
    },
    {
      kind: "power",
      name: "subagents",
      does: powers.subagents ? "Turn off subagents" : "Split up a large task",
      power: "subagents",
      isOn: powers.subagents,
    },
  ];
  return [
    ...starters.map((starter) => ({
      kind: "say" as const,
      name: nameOf(starter.label),
      does: starter.say,
      starter,
    })),
    ...own,
    ...OF_CLAUDE_CODE.filter(
      (c) => (hasChat || !c.inChat) && (commands === null || commands.includes(c.name)),
    ).map(({ name, does }) => ({ kind: "run" as const, name, does })),
  ];
}

const starts = (name: string, typed: string) =>
  name.startsWith(typed) || name.split(/[^\p{L}\p{N}]+/u).some((part) => part.startsWith(typed));

/** What fits what is written so far; none when that is not a command. */
export function matching(written: string, offer: Offer): Command[] {
  const typed = /^\/(\S*)$/.exec(written)?.[1]?.toLowerCase();
  if (typed !== undefined)
    return commandsFor(offer).filter(
      ({ kind, name }) =>
        // "clear" is Claude Code's word for a new chat; "c" alone is rather one that keeps this one.
        starts(name, typed) || (kind === "new" && typed.length > 1 && "clear".startsWith(typed)),
    );
  const model = /^\/model\s+(\S*)$/i.exec(written)?.[1]?.toLowerCase();
  if (model === undefined) return [];
  return offer.models
    .filter(({ id, name }) => starts(id.toLowerCase(), model) || starts(name.toLowerCase(), model))
    .map(({ id, name, about }) => ({
      kind: "use",
      name,
      does: about,
      model: { id, name, about },
      now: id === offer.model,
    }));
}
