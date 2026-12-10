// ViewService (spec 03 §4.4): per-user view overrides on top of the pack's default view.
import { toJsonPointer } from "../json.ts";
import { type LintIssue, lintPack } from "../packs/lint.ts";
import type { PackDefinition } from "../packs/types.ts";
import { resolveViewConfig, type ViewConfigIssue, viewOverrideSchema } from "../views/override.ts";
import type { ViewConfig } from "../views/schema.ts";
import { err, ok, type Result } from "./result.ts";
import { requirePack, runService, type ServiceDeps, validationFailed } from "./support.ts";

export interface ViewResult {
  view: ViewConfig;
  hasOverride: boolean;
  /** Problems with a stored override; when non-empty, `view` is the pack default. */
  warnings: ViewConfigIssue[];
}

const VIEW_RULES: ReadonlySet<LintIssue["rule"]> = new Set(["view_schema", "field_ref", "field_type"]);
const VIEW_HINT = "Fix the listed view settings and save again (or reset the view to the pack default).";

/** Lint a resolved view against the pack schema (spec 01 §3 rules 2–4: field refs + type compatibility). */
function lintView(pack: PackDefinition, view: ViewConfig): ViewConfigIssue[] {
  return lintPack({ ...pack, view })
    .filter((i) => VIEW_RULES.has(i.rule))
    .map((i) => ({ path: i.path.replace(/^view/, ""), message: i.message }));
}

function resolveAndLint(
  pack: PackDefinition,
  override: unknown,
): { view: ViewConfig; errors: ViewConfigIssue[] } {
  const resolved = resolveViewConfig(pack.view, override);
  if (resolved.errors.length > 0) return resolved;
  const issues = lintView(pack, resolved.view);
  return issues.length > 0 ? { view: pack.view, errors: issues } : resolved;
}

export class ViewService {
  constructor(private readonly deps: ServiceDeps) {}

  private run<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
    return runService(this.deps.packs, fn);
  }

  /**
   * The pack default merged with the user's override; a broken stored override falls back to the default.
   * So a pack view change that invalidates saved overrides silently discards people's customisations:
   * keep view refs and shapes stable, or migrate stored overrides.
   */
  getView(userId: string, packType: string): Promise<Result<ViewResult>> {
    return this.run<ViewResult>(async () => {
      const pack = requirePack(this.deps.packs, packType);
      const override = await this.deps.uow.forTenant(userId, (r) => r.viewConfigs.get(pack.type));
      if (override === null) return ok({ view: pack.view, hasOverride: false, warnings: [] });
      const { view, errors } = resolveAndLint(pack, override);
      return ok({ view, hasOverride: true, warnings: errors });
    });
  }

  /** Parse (viewOverrideSchema, strict), merge, re-validate and lint field refs; store only if all pass. */
  saveOverride(userId: string, packType: string, override: unknown): Promise<Result<ViewResult>> {
    return this.run<ViewResult>(async () => {
      const pack = requirePack(this.deps.packs, packType);
      const parsed = viewOverrideSchema.safeParse(override);
      if (!parsed.success) {
        return err(
          validationFailed(
            parsed.error.issues.map((i) => ({
              path: toJsonPointer(i.path),
              code: i.code,
              message: i.message,
            })),
            VIEW_HINT,
          ),
        );
      }
      const { view, errors } = resolveAndLint(pack, parsed.data);
      if (errors.length > 0) {
        return err(
          validationFailed(
            errors.map((e) => ({ ...e, code: "invalid_view" })),
            VIEW_HINT,
          ),
        );
      }
      await this.deps.uow.forTenant(userId, (r) => r.viewConfigs.upsert(pack.type, parsed.data));
      return ok({ view, hasOverride: true, warnings: [] });
    });
  }

  /** Back to the pack default. */
  resetOverride(userId: string, packType: string): Promise<Result<ViewResult>> {
    return this.run<ViewResult>(async () => {
      const pack = requirePack(this.deps.packs, packType);
      await this.deps.uow.forTenant(userId, (r) => r.viewConfigs.remove(pack.type));
      return ok({ view: pack.view, hasOverride: false, warnings: [] });
    });
  }
}
