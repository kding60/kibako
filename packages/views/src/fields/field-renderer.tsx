import type { Renderer } from "@core/vault/view";
import { DateField } from "./date.tsx";
import { DurationField } from "./duration.tsx";
import { LinkField } from "./link.tsx";
import { NumberField } from "./number.tsx";
import { RatingField } from "./rating.tsx";
import { TextField } from "./text.tsx";
import { TimesField } from "./times.tsx";
import type { FieldProps } from "./types.ts";

/** Renderer used when the view does not name one: inferred from the value's type. */
export function inferRenderer(value: unknown): Renderer {
  return typeof value === "number" ? "number" : "text";
}

export function FieldRenderer({ renderer, ...props }: FieldProps & { renderer?: Renderer }) {
  switch (renderer ?? inferRenderer(props.value)) {
    case "text":
      return <TextField {...props} />;
    case "number":
      return <NumberField {...props} />;
    case "rating":
      return <RatingField {...props} />;
    case "duration":
      return <DurationField {...props} />;
    case "date":
      return <DateField {...props} />;
    case "times":
      return <TimesField {...props} />;
    case "link":
      return <LinkField {...props} />;
  }
}
