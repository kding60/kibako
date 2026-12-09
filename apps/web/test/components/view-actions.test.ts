import { describe, expect, it, vi } from "vitest";
import {
  type ActionDeps,
  createActionHandler,
  interpolatePrompt,
  patchValue,
} from "@/components/views/actions";

const record = {
  id: "r1",
  packType: "recipes",
  title: "Pad Thai",
  data: { bookmarked: true, url: "https://x.example/" },
};

function deps(over: Partial<ActionDeps> = {}): ActionDeps {
  return {
    navigate: vi.fn(),
    openExternal: vi.fn(),
    patchField: vi.fn().mockResolvedValue({ ok: true }),
    archive: vi.fn().mockResolvedValue({ ok: true }),
    copy: vi.fn().mockResolvedValue(undefined),
    confirm: vi.fn().mockResolvedValue(true),
    notify: vi.fn(),
    ...over,
  };
}

describe("ActionHandler", () => {
  it("open_detail navigates to the record", async () => {
    const d = deps();
    await createActionHandler(d)({ type: "open_detail" }, record);
    expect(d.navigate).toHaveBeenCalledWith("/records/r1");
  });
  it("open_url opens only validated URLs", async () => {
    const d = deps();
    const handle = createActionHandler(d);
    await handle({ type: "open_url", field: "data.url" }, record);
    expect(d.openExternal).toHaveBeenCalledWith("https://x.example/");
    await handle(
      { type: "open_url", field: "data.url" },
      { ...record, data: { url: "javascript:alert(1)" } },
    );
    expect(d.openExternal).toHaveBeenCalledTimes(1);
    expect(d.notify).toHaveBeenCalledWith("error", expect.any(String));
  });
  it("patch_field toggle flips the current boolean; value writes the configured value", async () => {
    const d = deps();
    const handle = createActionHandler(d);
    await handle({ type: "patch_field", field: "data.bookmarked", toggle: true }, record);
    expect(d.patchField).toHaveBeenCalledWith("r1", "data.bookmarked", false);
    await handle({ type: "patch_field", field: "data.rating", value: 5 }, record);
    expect(d.patchField).toHaveBeenLastCalledWith("r1", "data.rating", 5);
    expect(patchValue({ type: "patch_field", field: "data.missing", toggle: true }, record)).toBe(true);
  });
  it("patch_field failures are reported", async () => {
    const d = deps({ patchField: vi.fn().mockResolvedValue({ ok: false, error: { message: "Not saved" } }) });
    await createActionHandler(d)({ type: "patch_field", field: "data.bookmarked", toggle: true }, record);
    expect(d.notify).toHaveBeenCalledWith("error", "Not saved");
  });
  it("trigger_mcp_prompt copies the interpolated prompt", async () => {
    const d = deps();
    await createActionHandler(d)({ type: "trigger_mcp_prompt", prompt: "Make {{title}} vegan" }, record);
    expect(d.copy).toHaveBeenCalledWith("Make Pad Thai vegan");
    expect(d.notify).toHaveBeenCalledWith("success", expect.stringContaining("copied"));
    expect(interpolatePrompt("{{title}} {{other}}", record)).toBe("Pad Thai {{other}}");
  });
  it("delete asks for confirmation, then archives", async () => {
    const no = deps({ confirm: vi.fn().mockResolvedValue(false) });
    await createActionHandler(no)({ type: "delete" }, record);
    expect(no.archive).not.toHaveBeenCalled();
    const yes = deps();
    await createActionHandler(yes)({ type: "delete" }, record);
    expect(yes.archive).toHaveBeenCalledWith("r1");
  });
});
