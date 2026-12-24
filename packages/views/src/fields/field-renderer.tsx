import type { FieldDisplay, Renderer } from "@core/domain";
import { useContext } from "react";
import { ViewHostContext } from "../host.ts";
import { BadgeField } from "./badge.tsx";
import { CurrencyField } from "./currency.tsx";
import { DateField } from "./date.tsx";
import { DurationField } from "./duration.tsx";
import { LinkField } from "./link.tsx";
import { NumberField } from "./number.tsx";
import { RatingField } from "./rating.tsx";
import { TextField } from "./text.tsx";
import type { FieldProps } from "./types.ts";

function MarkdownField({ value, className }: FieldProps) {
  const { Markdown } = useContext(ViewHostContext);
  return typeof value === "string" && value.trim() !== "" ? (
    <Markdown value={value} className={className} />
  ) : null;
}

/** Renderer used when the view does not name one: inferred from the value's type. */
export function inferRenderer(value: unknown): Renderer {
  if (typeof value === "number") return "number";
  if (Array.isArray(value)) return "badge";
  return "text";
}

export function FieldRenderer({
  renderer,
  ...props
}: FieldProps & { renderer?: Renderer; display?: Partial<FieldDisplay> }) {
  switch (renderer ?? inferRenderer(props.value)) {
    case "text":
      return <TextField {...props} />;
    case "number":
      return <NumberField {...props} />;
    case "badge":
      return <BadgeField {...props} />;
    case "currency":
      return <CurrencyField {...props} />;
    case "rating":
      return <RatingField {...props} />;
    case "duration":
      return <DurationField {...props} />;
    case "date":
      return <DateField {...props} />;
    case "markdown":
      return <MarkdownField {...props} />;
    case "link":
      return <LinkField {...props} />;
    default:
      return null;
  }
}
