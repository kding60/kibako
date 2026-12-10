import type { FieldDisplay, Renderer } from "@core/domain";
import dynamic from "next/dynamic";
import { BadgeField } from "./badge";
import { CurrencyField } from "./currency";
import { DateField } from "./date";
import { DurationField } from "./duration";
import { LinkField } from "./link";
import { NumberField } from "./number";
import { RatingField } from "./rating";
import { TextField } from "./text";
import type { FieldProps } from "./types";

// Lazy-loaded so `react-markdown` (~190 KB) is not bundled into collection/card client chunks
// unless a collection view actually renders a `markdown` field. Detail pages import `MarkdownField`
// directly in the server-rendered `blocks/markdown.tsx`.
const MarkdownField = dynamic(() => import("./markdown").then((m) => m.MarkdownField));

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
