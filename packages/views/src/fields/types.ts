import type { FieldDisplay } from "@core/vault/view";

export interface FieldProps {
  value: unknown;
  /** The view's display settings for this field. */
  display?: Pick<FieldDisplay, "unit" | "max" | "decimals">;
  className?: string;
}
