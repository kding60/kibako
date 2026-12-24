import type { FieldDisplay } from "@core/domain";

export interface FieldProps {
  value: unknown;
  /** The view's display settings for this field (label, unit, format). */
  display?: Pick<FieldDisplay, "unit" | "format" | "label">;
  /** Reference time for relative dates (tests, static rendering). */
  now?: Date;
  className?: string;
}
