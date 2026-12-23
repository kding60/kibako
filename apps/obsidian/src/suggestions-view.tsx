import type { ReactNode } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { ReactView } from "./react-view.tsx";
import { Suggestions } from "./suggestions.tsx";
import type { Host } from "./ui.tsx";

export const SUGGESTIONS_VIEW = "kibako-suggestions";

/** Everything assistants suggested, in one place. */
export class SuggestionsView extends ReactView {
  override navigation = true;

  getViewType(): string {
    return SUGGESTIONS_VIEW;
  }

  getDisplayText(): string {
    return "Suggestions";
  }

  override getIcon(): string {
    return "inbox";
  }

  protected draw(host: Host): ReactNode {
    const items = host.store.suggestions;
    return (
      <div className="mx-auto max-w-[56rem] px-4 pt-7 pb-16 sm:px-8 sm:pt-10">
        <PageHeader
          title="Suggestions"
          description="Changes your assistants want to make to what is already there. Nothing happens until you say so."
        />
        {items.length === 0 ? (
          <EmptyState title="Nothing is waiting" illustration="caught-up">
            When an assistant wants to change or delete something in a note, it asks here first.
          </EmptyState>
        ) : (
          <Suggestions host={host} items={items} named />
        )}
      </div>
    );
  }
}
