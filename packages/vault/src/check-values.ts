// A note's values against its type's schema, as complaints a person or an assistant can act on.
import type * as z from "zod";

export interface ValueProblem {
  /** The property or section. */
  key: string;
  missing: boolean;
  message: string;
}

function expected(issue: z.core.$ZodIssue): string | undefined {
  switch (issue.code) {
    case "invalid_type":
      return issue.expected;
    case "invalid_value":
      return issue.values.map((v) => JSON.stringify(v)).join(" | ");
    default:
      return undefined;
  }
}

export function checkValues(schema: z.ZodObject, data: unknown): ValueProblem[] {
  const result = schema.safeParse(data, { reportInput: true });
  if (result.success) return [];
  const squash = (text: string) => text.replace(/\s/g, "");
  return result.error.issues.map((issue) => {
    const wanted = expected(issue);
    const said = wanted === undefined || squash(issue.message).includes(squash(wanted));
    return {
      key: String(issue.path[0] ?? ""),
      missing: issue.code === "invalid_type" && issue.input === undefined,
      message: said ? issue.message : `${issue.message} (expected ${wanted})`,
    };
  });
}
