import type { WorkspaceLeaf } from "obsidian";
import type { ReactNode } from "react";
import { ReactView } from "../react-view.tsx";
import type { Host } from "../ui.tsx";
import { Ask } from "./ask.tsx";
import type { Asking } from "./asking.ts";
import type { OpenNow } from "./open-now.ts";

export const ASK_VIEW = "kibako-ask";

/** The chat, in the right sidebar. */
export class AskView extends ReactView {
  constructor(
    leaf: WorkspaceLeaf,
    host: () => Host,
    private asking: Asking,
    private openNow: () => OpenNow | null,
  ) {
    super(leaf, host);
  }

  getViewType(): string {
    return ASK_VIEW;
  }

  getDisplayText(): string {
    return "Kibako AI";
  }

  override getIcon(): string {
    return "message-circle";
  }

  focusBox(): void {
    // Or the first of the chats, while those are listed.
    const first = this.contentEl.querySelector<HTMLElement>("textarea, ol button");
    (first ?? this.contentEl.querySelector("button"))?.focus();
  }

  protected draw(host: Host): ReactNode {
    return <Ask host={host} asking={this.asking} open={this.openNow()} />;
  }
}
