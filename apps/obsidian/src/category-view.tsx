import { EmptyState, PageHeader } from "@core/views";
import { cn } from "cn";
import type { ViewStateResult, WorkspaceLeaf } from "obsidian";
import type { ReactNode } from "react";
import { byCategory, isCategory } from "./categories.ts";
import { ComingUp, RecentlyChanged, ROW, Section } from "./home.tsx";
import { lately } from "./home-view.tsx";
import { Icon } from "./icon.tsx";
import { ReactView } from "./react-view.tsx";
import { collectionHref, type Host } from "./ui.tsx";

export const CATEGORY_VIEW = "kibako-category";

/** One category: its collections, and what is coming up and changed lately in them. */
export class CategoryView extends ReactView {
  override navigation = true;
  category = "";
  /** Draws the sidebar's highlight again too: going Back between categories is not an event of Obsidian's. */
  private moved: () => Promise<void>;

  constructor(leaf: WorkspaceLeaf, host: () => Host, moved: () => Promise<void>) {
    super(leaf, host);
    this.moved = moved;
  }

  getViewType(): string {
    return CATEGORY_VIEW;
  }

  getDisplayText(): string {
    return this.category || "Category";
  }

  override getIcon(): string {
    return "library";
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), category: this.category };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const category = (state as { category?: unknown } | null)?.category;
    const next = typeof category === "string" ? category : "";
    // So that Back returns to the category the person came from.
    if (next !== this.category) result.history = true;
    this.category = next;
    await super.setState(state, result);
    // Obsidian wrote the bar above the page before it knew the category.
    this.containerEl.querySelector(".view-header-title")?.setText(this.getDisplayText());
    await this.moved();
  }

  protected async draw(host: Host): Promise<ReactNode> {
    const { store } = host;
    const found = byCategory(store.collections()).categories.find((c) => isCategory(c.name, this.category));
    const collections = found?.collections ?? [];
    const { highlights, recent } = await lately(store, collections);
    return (
      <div className="mx-auto max-w-[70rem] px-4 pt-7 pb-16 sm:px-8 sm:pt-10">
        <PageHeader title={found?.name ?? this.getDisplayText()} />
        {found ? (
          <div
            className={cn(
              "grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-11",
              highlights.length > 0 && "lg:grid-cols-[minmax(0,1fr)_18rem] lg:grid-rows-[auto_1fr]",
            )}
          >
            <Section title="Collections" bare className="lg:col-start-1">
              {collections.map(({ type, files }) => (
                <li key={type.id} className="border-rule border-b">
                  <a href={collectionHref(type)} className={cn(ROW, "py-3")}>
                    <Icon name={type.icon} className="text-primary" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{type.name}</span>
                      {type.about ? (
                        <span className="block text-muted-foreground text-sm">{type.about}</span>
                      ) : null}
                    </span>
                    <span className="tabular text-muted-foreground text-sm">{files.length}</span>
                  </a>
                </li>
              ))}
            </Section>
            <ComingUp host={host} highlights={highlights} />
            <RecentlyChanged host={host} recent={recent} />
          </div>
        ) : (
          <EmptyState title="No collections in this category now" illustration="connect">
            A collection is here when its file in the _types folder says “category: {this.getDisplayText()}”.
          </EmptyState>
        )}
      </div>
    );
  }
}
