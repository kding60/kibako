import { datedLines } from "@core/vault/view";
import type { ViewStateResult } from "obsidian";
import type { ReactNode } from "react";
import { entriesOf } from "./daily-notes.ts";
import { reminding } from "./home-view.tsx";
import { Journal, today } from "./journal.tsx";
import { ReactView } from "./react-view.tsx";
import { type Host, now, timeZone } from "./ui.tsx";

export const JOURNAL_VIEW = "kibako-journal";
/** Days at a time. */
const SHOWN = 30;

/** The daily notes read back: day after day, or what stands under one heading on all of them. */
export class JournalView extends ReactView {
  override navigation = true;
  private heading: string | null = null;
  private shown = SHOWN;
  /** The month the person turned to; null for the one it is. */
  private month: string | null = null;

  getViewType(): string {
    return JOURNAL_VIEW;
  }

  getDisplayText(): string {
    return "Journal";
  }

  override getIcon(): string {
    return "calendar-days";
  }

  // What was being read, for Back from a day that was opened to write in.
  override getState(): Record<string, unknown> {
    return { ...super.getState(), heading: this.heading, shown: this.shown, month: this.month };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const { heading, shown, month } = (state ?? {}) as Record<"heading" | "shown" | "month", unknown>;
    this.heading = typeof heading === "string" ? heading : null;
    this.shown = typeof shown === "number" && shown > SHOWN ? shown : SHOWN;
    this.month = typeof month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : null;
    await super.setState(state, result);
    await this.refresh();
  }

  override getEphemeralState(): Record<string, unknown> {
    return { ...super.getEphemeralState(), scroll: this.contentEl.scrollTop };
  }

  override setEphemeralState(state: unknown): void {
    super.setEphemeralState(state);
    const scroll = (state as { scroll?: unknown } | null)?.scroll;
    if (typeof scroll === "number" && scroll > 0) void this.scrollBack(scroll);
  }

  /** Obsidian fills in the days one by one, so the page is not as long as it was for a moment. */
  private async scrollBack(to: number): Promise<void> {
    const { contentEl } = this;
    let taken = false;
    const take = () => {
      taken = true;
    };
    const signs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const sign of signs) contentEl.addEventListener(sign, take, { passive: true });
    for (let i = 0; i < 12 && !taken; i++) {
      contentEl.scrollTop = to;
      await new Promise((done) => window.setTimeout(done, 50));
    }
    for (const sign of signs) contentEl.removeEventListener(sign, take);
  }

  protected async draw(host: Host): Promise<ReactNode> {
    const { store } = host;
    const days = store.days();
    const headings = store.headingsOf(days);
    // A heading that is on no two days any more is not in the menu either.
    const heading = this.heading !== null && headings.includes(this.heading) ? this.heading : null;
    const { entries, more } = await entriesOf(days, heading, this.shown, (day) => store.partsOf(day));
    const month = this.month ?? today().slice(0, 7);
    const lines =
      store.dailyNotes() === null
        ? null
        : datedLines(await reminding(store, store.collections()), month, {
            now: now(),
            timeZone: timeZone(),
          });
    return (
      <Journal
        host={host}
        entries={entries}
        more={more}
        headings={headings}
        heading={heading}
        choose={(next) => {
          this.heading = next;
          this.shown = SHOWN;
          void this.refresh();
        }}
        month={
          lines && {
            month,
            firstWeekday: store.firstWeekday(),
            written: new Map(days.map((d) => [d.date, d.file])),
            lines,
          }
        }
        showMonth={(next) => {
          this.month = next === today().slice(0, 7) ? null : next;
          void this.refresh();
        }}
        showMore={() => {
          this.shown += SHOWN;
          void this.refresh();
        }}
      />
    );
  }
}
