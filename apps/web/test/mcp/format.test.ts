// Unit tests for the pure MCP formatting layer (lib/mcp/format.ts) and helpers.
import type { RevisionSummary, ServiceError } from "@core/domain";
import { describe, expect, it } from "vitest";
import { supportsMcpApps } from "@/lib/mcp/apps";
import {
  describeError,
  formatGateError,
  formatResolveError,
  formatRevert,
  internalErrorResult,
  serviceErrorResult,
  toJsonSafe,
} from "@/lib/mcp/format";
import { sanitizeClientName } from "@/lib/mcp/tools";

const at = new Date("2026-12-06T14:02:00.000Z");
const revision: RevisionSummary = {
  id: "rev-2",
  operation: "update",
  actor: "agent",
  actorDetail: "Claude",
  changedFields: ["company", "role"],
  approvedVia: null,
  createdAt: at,
};

describe("toJsonSafe", () => {
  it("turns Dates into ISO strings at any depth and drops undefined", () => {
    expect(toJsonSafe({ a: at, b: [{ c: at }], d: undefined, e: null, f: 1 })).toEqual({
      a: "2026-12-06T14:02:00.000Z",
      b: [{ c: "2026-12-06T14:02:00.000Z" }],
      e: null,
      f: 1,
    });
  });
});

describe("formatGateError", () => {
  it("adds expected/received only when the message does not already say it", () => {
    expect(
      formatGateError({
        path: "/a",
        code: "invalid_type",
        message: "Required field is missing (expected string).",
        expected: "string",
        received: "missing",
      }),
    ).toBe("- /a: Required field is missing (expected string).");
    expect(
      formatGateError({
        path: "/x/0/itm",
        code: "unrecognized_keys",
        message: "Unknown field.",
        expected: "did you mean 'item'?",
      }),
    ).toBe("- /x/0/itm: Unknown field. (did you mean 'item'?)");
    expect(
      formatGateError({
        path: "/n",
        code: "invalid_type",
        message: "Wrong type.",
        expected: "number",
        received: "string",
      }),
    ).toBe("- /n: Wrong type. (expected number, received string)");
    expect(formatGateError({ path: "", code: "custom", message: "Bad." })).toBe("- /: Bad.");
  });
});

describe("serviceErrorResult", () => {
  const cases: [ServiceError, RegExp, Record<string, unknown>][] = [
    [
      {
        code: "VALIDATION_FAILED",
        errors: [{ path: "/title", code: "too_small", message: "Too short." }],
        hint: "Fix it.",
      },
      /^Validation failed \(1 error\):\n- \/title: Too short\.\nFix it\.$/,
      { error: "VALIDATION_FAILED", hint: "Fix it." },
    ],
    [
      { code: "UNKNOWN_PACK", packType: "x", available: ["a", "b"] },
      /Unknown pack_type "x"\. Available packs: a, b/,
      { error: "UNKNOWN_PACK", pack_type: "x", available: ["a", "b"] },
    ],
    [{ code: "PACK_DISABLED", packType: "recipes" }, /disabled the "recipes" pack/, { pack_type: "recipes" }],
    [{ code: "NOT_FOUND", id: "r1" }, /No record with id r1/, { id: "r1" }],
    [
      { code: "NOT_FOUND", id: "r1", pendingChanges: [{ id: "p1", operation: "create" }] },
      /still pending in the Inbox, waiting for the user's approval \(create p1\)/,
      { pending_change_id: "p1", pending_changes: [{ id: "p1", operation: "create" }] },
    ],
    [
      { code: "PACK_MISMATCH", id: "r1", expected: "recipes", actual: "relationships" },
      /Retry with pack_type "relationships"/,
      { expected: "recipes", actual: "relationships" },
    ],
    [
      { code: "DUPLICATE_CANDIDATE", candidates: [{ id: "r1", title: "Sarah" }] },
      /- Sarah \(r1\)[\s\S]*allow_duplicate: true/,
      { candidates: [{ id: "r1", title: "Sarah" }] },
    ],
    [
      { code: "INVALID_STATE", message: "Already archived." },
      /^Already archived\.$/,
      { message: "Already archived." },
    ],
    [{ code: "FORBIDDEN", message: "Users only." }, /^Users only\.$/, { error: "FORBIDDEN" }],
    [{ code: "CONFLICT", message: "Id taken." }, /^Id taken\.$/, { message: "Id taken." }],
  ];
  it.each(cases)("%# %o", (error, text, structured) => {
    const result = serviceErrorResult(error);
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: expect.stringMatching(text) }]);
    expect(result.structuredContent).toMatchObject({ error: error.code, ...structured });
  });

  it("CONFLICT lists the newer revisions (capped list, true total) and how to proceed", () => {
    const { text, details } = describeError({
      code: "CONFLICT",
      message: "Revision rev-1 is not the latest change.",
      newerRevisions: [revision],
      newerCount: 3,
    });
    expect(text.split("\n")).toEqual([
      "Revision rev-1 is not the latest change.",
      "3 newer changes would also be undone:",
      "- 2026-12-06 14:02 UTC update by agent (Claude); fields: company, role; revision_id rev-2",
      "… and 2 more.",
      "Confirm with the user that these may be discarded too; only then call revert_record again with discard_newer: true.",
    ]);
    expect(details).toEqual({
      message: "Revision rev-1 is not the latest change.",
      newer_count: 3,
      newer_revisions: [
        {
          id: "rev-2",
          operation: "update",
          actor: "agent",
          actor_detail: "Claude",
          changed_fields: ["company", "role"],
          approved_via: null,
          created_at: "2026-12-06T14:02:00.000Z",
        },
      ],
    });
  });
});

describe("internalErrorResult", () => {
  it("is generic", () => {
    expect(internalErrorResult()).toMatchObject({
      isError: true,
      structuredContent: { error: "INTERNAL_ERROR" },
    });
  });
});

describe("formatRevert", () => {
  it("maps applied, staged and no-op reverts", () => {
    expect(
      formatRevert({
        recordId: "r",
        revertedRevisionId: "a",
        revisionId: "b",
        status: "active",
        receipt: "R",
        url: "u",
      }).structuredContent,
    ).toEqual({
      success: true,
      record_id: "r",
      reverted_revision_id: "a",
      new_revision_id: "b",
      status: "active",
      receipt: "R",
      url: "u",
    });
    expect(
      formatRevert({
        recordId: "r",
        revertedRevisionId: "a",
        pendingChangeId: "p",
        status: "pending",
        receipt: "R",
        url: "u",
      }).structuredContent,
    ).toEqual({
      success: true,
      record_id: "r",
      reverted_revision_id: "a",
      pending_change_id: "p",
      status: "pending",
      receipt: "R",
      url: "u",
    });
  });
});

describe("formatResolveError", () => {
  it("reports a failed approval as status failed with the errors", () => {
    const result = formatResolveError("p1", {
      code: "VALIDATION_FAILED",
      errors: [{ path: "/x", code: "c", message: "Bad." }],
      hint: "Edit it.",
      pendingStatus: "failed",
    });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({
      success: false,
      error: "VALIDATION_FAILED",
      pending_change_id: "p1",
      status: "failed",
      pending_status: "failed",
      errors: [{ path: "/x" }],
    });
  });

  it("leaves status out when the change is still pending", () => {
    const result = formatResolveError("p1", {
      code: "INVALID_STATE",
      message: "Archived.",
      pendingStatus: "pending",
    });
    expect(result.structuredContent).toMatchObject({ pending_status: "pending" });
    expect(result.structuredContent?.status).toBeUndefined();
  });
});

describe("sanitizeClientName", () => {
  it("strips control characters, collapses whitespace, caps length, rejects blanks", () => {
    expect(sanitizeClientName("  Claude\u0000 \n Code ")).toBe("Claude Code");
    expect(sanitizeClientName("x".repeat(100))).toHaveLength(64);
    expect(sanitizeClientName("   ")).toBeNull();
    expect(sanitizeClientName(undefined)).toBeNull();
    expect(sanitizeClientName(42)).toBeNull();
  });
});

describe("supportsMcpApps", () => {
  it("requires the ui extension listing the mcp-app HTML profile", () => {
    expect(supportsMcpApps(undefined)).toBe(false);
    expect(supportsMcpApps({})).toBe(false);
    expect(supportsMcpApps({ extensions: { "io.modelcontextprotocol/ui": {} } })).toBe(false);
    expect(
      supportsMcpApps({ extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html"] } } }),
    ).toBe(false);
    expect(
      supportsMcpApps({
        extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } },
      }),
    ).toBe(true);
  });
});
