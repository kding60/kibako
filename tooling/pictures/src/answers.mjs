// Stands in for Claude Code in the picture of the chat, so that it needs no account and is the same each time.
// The program that is run is made of this in shoot.ts, which also makes the changes that it speaks of.
import { createInterface } from "node:readline";

const NOTE = "people/Hannah Moore.md";
const ANSWERS = [
  {
    text: "[[Priya Raman]] on Tuesday, and [[Hannah Moore]] on Thursday.\n\nYou noted a glaze sampler set for Priya, and neoprene gloves for Hannah.",
  },
  {
    done: [
      `Saved ${NOTE}.`,
      "Not changed yet: it changes what is already there, so it waits for the user in _suggestions/chat.md. ",
    ],
    text: "Logged the swim. Ticking off the book waits for you:",
  },
];
const MODELS = [
  { value: "opus", displayName: "Opus", description: "Opus 5.6 · For complex work and everyday tasks" },
  { value: "sonnet", displayName: "Sonnet", description: "Sonnet 5.6 · Most efficient for simpler tasks" },
];

const say = (line) => process.stdout.write(`${JSON.stringify(line)}\n`);
let asked = 0;
for await (const line of createInterface({ input: process.stdin })) {
  const { type, request, request_id } = JSON.parse(line);
  if (type === "control_request") {
    const response = request.subtype === "initialize" ? { models: MODELS, commands: [] } : {};
    say({ type: "control_response", response: { subtype: "success", request_id, response } });
    continue;
  }
  const { done = [], text } = ANSWERS[asked++] ?? { text: "" };
  for (const [at, content] of done.entries()) {
    const id = `${asked}-${at}`;
    const use = { type: "tool_use", id, name: "mcp__kibako__change_note", input: { path: NOTE } };
    say({ type: "assistant", message: { content: [use] } });
    say({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content }] } });
  }
  say({ type: "assistant", message: { content: [{ type: "text", text }] } });
  say({ type: "result", subtype: "success", is_error: false, result: text });
}
