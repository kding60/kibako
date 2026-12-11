// Redesign pass (2026-12-07): sections by attention, the Inbox review desk's keys and moves,
// cooking mode. Spec 05 "Changes (2026-12-07): redesign pass".
import { fixtures, recipesPack, relationshipsPack } from "@core/packs";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InboxKeys } from "@/components/app/suggestions-desk";
import { InboxItemActions } from "@/components/app/suggestions-item";
import { CollectionRenderer } from "@/components/views/collection-renderer";
import { DetailPageRenderer } from "@/components/views/detail-page-renderer";
import { byLetter, indexLetter } from "@/components/views/sectioned-cards-view";
import type { ViewRecord } from "@/components/views/types";
import { groupBySignals } from "@/lib/view-utils/signals";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const actions = vi.hoisted(() => ({
  approvePendingAction: vi.fn(),
  rejectPendingAction: vi.fn(),
  approveAllPendingAction: vi.fn(),
}));
vi.mock("@/lib/actions/pending", () => actions);
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));

const NOW = new Date("2026-12-08T12:00:00Z");
const person = (id: string, data: Record<string, unknown>): ViewRecord => ({
  id,
  packType: "relationships",
  title: String(data.name),
  data,
});

const people = [
  person("tom", { name: "Tom Okafor" }),
  person("elena", {
    name: "Elena García",
    last_contact_date: "2026-08-21",
    follow_ups: [{ what: "Lend her the book", done: false }],
  }),
  person("priya", {
    name: "Priya Raman",
    birthday: "1990-12-18",
    follow_ups: [{ what: "Send the glaze link", due: "2026-12-11", done: false }],
  }),
  person("mum", {
    name: "Mum",
    birthday: "--12-10",
    follow_ups: [
      { what: "Book the train", due: "2026-12-01", done: true },
      { what: "Call about Christmas", due: "2026-12-05", done: false },
    ],
  }),
  person("marcus", {
    name: "Marcus Lee",
    last_contact_date: "2026-05-01",
    follow_ups: [{ what: "x", done: true }],
  }),
];

describe("collection sections (spec 01 collection.sections)", () => {
  const sections = relationshipsPack.view.collection.sections;
  if (!sections) throw new Error("relationships declares sections");

  it("Follow-ups: everyone with an open follow-up, overdue first, then soonest due, then undated", () => {
    const groups = groupBySignals(sections.groups, people, { now: NOW });
    expect(groups.map((g) => g.title)).toEqual(["Things you said you'd do"]);
    expect(groups[0]?.items.map((i) => i.record.id)).toEqual(["mum", "priya", "elena"]);
    expect(groups[0]?.items.map((i) => i.signal.text)).toEqual([
      "Call about Christmas · was due 3 days ago",
      "Send the glaze link · due Friday",
      "Lend her the book",
    ]);
  });

  it("sections cover every record given, not a first page of 100", () => {
    const many = Array.from({ length: 150 }, (_, i) =>
      person(`p${i}`, {
        name: `Person ${String(i).padStart(3, "0")}`,
        follow_ups: i % 50 === 49 ? [{ what: `Task ${i}`, done: false }] : [],
      }),
    );
    render(
      <CollectionRenderer
        records={many}
        config={relationshipsPack.view.collection}
        layout="cards"
        now={NOW}
      />,
    );
    const group = screen.getByRole("region", { name: /Things you said you'd do/ });
    expect(
      within(group)
        .getAllByRole("article")
        .map((a) => a.getAttribute("data-record-id")),
    ).toEqual(["p49", "p99", "p149"]);
    expect(within(screen.getByRole("region", { name: /Everyone/ })).getAllByRole("link")).toHaveLength(150);
  });

  it("index letters drop accents and file non-letters under #", () => {
    expect(indexLetter("Élodie")).toBe("E");
    expect(indexLetter("3 Musketeers")).toBe("#");
    const groups = byLetter(["mum", "Marcus", "élodie", "2nd"], (s) => s);
    expect(groups.map((g) => [g.letter, g.items])).toEqual([
      ["#", ["2nd"]],
      ["E", ["élodie"]],
      ["M", ["Marcus", "mum"]],
    ]);
  });

  it("cards layout: attention groups as cards, then everyone A–Z under letter tabs", () => {
    render(
      <CollectionRenderer
        records={people}
        config={relationshipsPack.view.collection}
        layout="cards"
        now={NOW}
      />,
    );
    const followUps = screen.getByRole("region", { name: /Things you said you'd do/ });
    expect(within(followUps).getAllByRole("article")).toHaveLength(3);
    expect(screen.queryByRole("region", { name: /Coming up|catch-up/ })).not.toBeInTheDocument();
    const everyone = screen.getByRole("region", { name: /Everyone/ });
    expect(
      within(everyone)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["E", "M", "P", "T"]);
    expect(
      within(everyone)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Elena García", "Marcus Lee", "Mum", "Priya Raman", "Tom Okafor"]);
  });

  it("while searching (kept order) the cards are one flat grid; the table never groups", () => {
    const { rerender } = render(
      <CollectionRenderer
        records={people}
        config={relationshipsPack.view.collection}
        layout="cards"
        preserveOrder
        now={NOW}
      />,
    );
    expect(screen.queryByRole("region", { name: /Things you said you'd do/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(people.length);
    rerender(
      <CollectionRenderer
        records={people}
        config={relationshipsPack.view.collection}
        layout="table"
        now={NOW}
      />,
    );
    expect(screen.queryByRole("region", { name: /Everyone/ })).not.toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
  });
});

describe("Inbox review desk: keyboard shortcuts", () => {
  beforeEach(() => {
    router.push.mockReset();
    router.replace.mockReset();
    document.body.innerHTML = "";
  });

  const keys = (
    <InboxKeys
      prevHref="/suggestions?item=a"
      nextHref="/suggestions?item=c"
      ids={["a", "b", "c"]}
      currentId="b"
    />
  );

  it("j / k move to the next / previous change", () => {
    render(keys);
    fireEvent.keyDown(window, { key: "j" });
    expect(router.push).toHaveBeenLastCalledWith("/suggestions?item=c");
    fireEvent.keyDown(window, { key: "k" });
    expect(router.push).toHaveBeenLastCalledWith("/suggestions?item=a");
  });

  it("a / r press the change's own Approve / Reject buttons", () => {
    const approve = vi.fn();
    const reject = vi.fn();
    render(
      <>
        {keys}
        <button type="button" data-inbox-action="approve" onClick={approve}>
          Approve
        </button>
        <button type="button" data-inbox-action="reject" onClick={reject}>
          Reject
        </button>
      </>,
    );
    fireEvent.keyDown(window, { key: "a" });
    fireEvent.keyDown(window, { key: "r" });
    expect(approve).toHaveBeenCalledTimes(1);
    expect(reject).toHaveBeenCalledTimes(1);
  });

  it("never fires while typing in a field, or with a modifier key", () => {
    const approve = vi.fn();
    render(
      <>
        {keys}
        <input aria-label="Name" />
        <button type="button" data-inbox-action="approve" onClick={approve}>
          Approve
        </button>
      </>,
    );
    const input = screen.getByRole("textbox", { name: "Name" });
    fireEvent.keyDown(input, { key: "a" });
    fireEvent.keyDown(input, { key: "j" });
    fireEvent.keyDown(window, { key: "a", metaKey: true });
    fireEvent.keyDown(window, { key: "j", ctrlKey: true });
    expect(approve).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("selects the change named by an older /suggestions#<id> link", () => {
    window.location.hash = "#c";
    render(keys);
    expect(router.replace).toHaveBeenCalledWith("/suggestions?item=c");
    window.location.hash = "";
  });

  it("after a decision the desk moves on to the next change", async () => {
    actions.approvePendingAction.mockResolvedValue({ ok: true, recordId: "r", revisionId: "v" });
    render(
      <InboxItemActions
        item={{ id: "b", operation: "update", title: "Marcus", currentData: {}, proposedData: {} }}
        schema={null}
        nextHref="/suggestions?item=c"
      >
        <p>diff</p>
      </InboxItemActions>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    });
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith("/suggestions?item=c", { scroll: false }),
    );
  });
});

describe("cooking mode (detail.follow_along)", () => {
  it("toggles large, tickable steps; nothing is saved", () => {
    render(
      <DetailPageRenderer
        data={{
          id: "p",
          packType: "recipes",
          data: structuredClone(fixtures.recipes[0]) as Record<string, unknown>,
        }}
        config={recipesPack.view.detail}
      />,
    );
    const toggle = screen.getByRole("button", { name: /Cooking mode/ });
    const method = screen.getByRole("region", { name: "Method" });
    expect(within(method).queryAllByRole("button")).toHaveLength(0);
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    const steps = within(method).getAllByRole("button");
    expect(steps[0]).toHaveAttribute("aria-current", "step");
    fireEvent.click(steps[0] as HTMLElement);
    expect(steps[0]).toHaveAttribute("aria-pressed", "true");
    expect(steps[1]).toHaveAttribute("aria-current", "step");
    // Escape leaves the mode.
    fireEvent.keyDown(window, { key: "Escape" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
  });

  it("is offered only when the page has steps", () => {
    render(
      <DetailPageRenderer
        data={{ id: "p", packType: "recipes", data: { title: "Toast", ingredients: [{ item: "bread" }] } }}
        config={recipesPack.view.detail}
      />,
    );
    expect(screen.queryByRole("button", { name: /Cooking mode/ })).not.toBeInTheDocument();
  });
});
