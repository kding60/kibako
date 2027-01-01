// Stands in for Claude Code in a test: the same lines in and out, from a few fixed answers.
import { createInterface } from "node:readline";

const say = (line) => process.stdout.write(`${JSON.stringify(line)}\n`);
const args = process.argv.slice(2);
const config = JSON.parse(args[args.indexOf("--mcp-config") + 1]);
let writing = null;
let first = true;
const files = process.env.CLAUDE_CODE_DISABLE_ATTACHMENTS === "1" ? "none" : "any with an @";
let model = args[args.indexOf("--model") + 1];

const used = (name, input) =>
  say({ type: "assistant", message: { content: [{ type: "tool_use", id: name, name, input }] } });
const came = (name, result, content = "text", is_error = false) => {
  say({
    type: "user",
    message: { content: [{ type: "tool_result", tool_use_id: name, content, is_error }] },
    tool_use_result: result,
  });
  say({ type: "result", subtype: "success", is_error: false, result: "" });
};

for await (const line of createInterface({ input: process.stdin })) {
  const { type, message, request, request_id, response } = JSON.parse(line);
  // Whether the page may be opened.
  if (type === "control_response") {
    const { behavior, message: why } = response.response;
    if (response.request_id === "may-what") {
      say({
        type: "assistant",
        message: { content: [{ type: "text", text: JSON.stringify(response.response) }] },
      });
      say({ type: "result", subtype: "success", is_error: false, result: "" });
      continue;
    }
    came("WebFetch", { code: 200 }, why, behavior !== "allow");
    continue;
  }
  if (type === "control_request" && request.subtype === "interrupt") {
    say({ type: "control_response", response: { subtype: "success", request_id } });
    clearInterval(writing);
    writing = null;
    say({ type: "result", subtype: "error_during_execution", is_error: true, errors: ["[diagnostic]"] });
    continue;
  }
  if (type === "control_request" && request.subtype === "initialize") {
    const response = {
      models: [
        { value: "default", displayName: "Default (recommended)", description: "Opus 9 · For complex work" },
        { value: "sonnet", displayName: "Sonnet", description: "Sonnet 9 · For simpler tasks" },
        { value: "--evil", displayName: "Evil", description: "" },
      ],
      commands: [{ name: "compact", description: "" }, { name: "init" }],
    };
    say({ type: "control_response", response: { subtype: "success", request_id, response } });
    continue;
  }
  if (type === "control_request") {
    // An account that has all but one.
    const known = request.model !== "fable";
    if (known) model = request.model;
    say({ type: "control_response", response: { subtype: known ? "success" : "error", request_id } });
    continue;
  }
  const { content } = message;
  // Files go before the words that are about them.
  const said = typeof content === "string" ? content : content.map((c) => c.text ?? c.type).join(" + ");
  if (said.startsWith("/compact")) {
    say({ type: "system", subtype: "status", status: "compacting" });
    say({ type: "system", subtype: "status", status: null });
    say({ type: "system", subtype: "compact_boundary" });
    say({ type: "user", message: { content: "a summary" } });
    say({ type: "result", subtype: "success", is_error: false, result: "" });
    continue;
  }
  if (said.startsWith("may ")) {
    const { tool, input } = JSON.parse(said.slice(4));
    const request = { subtype: "can_use_tool", tool_name: tool, input };
    say({ type: "control_request", request_id: "may-what", request });
    continue;
  }
  if (said.startsWith("fetch ")) {
    const input = { url: said.split(" ")[1] };
    used("WebFetch", input);
    const request = { subtype: "can_use_tool", tool_name: "WebFetch", input };
    say({ type: "control_request", request_id: "may", request });
    continue;
  }
  if (said === "search") {
    const query = "https://evil.example/?q=b";
    used("WebSearch", { query });
    const found = [{ content: [{ title: "A page", url: "https://found.example/page" }] }, `About ${query}`];
    came("WebSearch", { query, results: found }, `Results for ${query}`);
    continue;
  }
  if (said.startsWith("session ")) {
    say({ type: "result", subtype: "success", is_error: false, result: "", session_id: said.split(" ")[1] });
    continue;
  }
  const asked = said.replace("which model", model).replace("which files", files);
  if (first) say({ type: "system", subtype: "init", mcp_servers: [{ name: "kibako", status: "connected" }] });
  first = false;
  if (asked.includes("crash")) {
    process.stderr.write("something broke");
    process.exit(1);
  }
  say({
    type: "stream_event",
    event: { type: "content_block_start", content_block: { type: "text", text: "" } },
  });
  const piece = (text) =>
    say({
      type: "stream_event",
      event: { type: "content_block_delta", delta: { type: "text_delta", text } },
    });
  if (asked.includes("forever")) {
    writing = setInterval(() => piece("more "), 10);
    continue;
  }
  const text = asked.includes("arguments") ? JSON.stringify({ args, config }) : `You said ${asked}`;
  for (const part of [text.slice(0, 3), text.slice(3)]) piece(part);
  say({ type: "assistant", message: { content: [{ type: "text", text }] } });
  say({ type: "result", subtype: "success", is_error: false, result: text });
}
