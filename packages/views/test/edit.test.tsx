import type { DetailSpec } from "@core/vault/view";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DetailPageRenderer } from "../src/detail-page-renderer.tsx";
import { dayOf } from "../src/fields/edit.tsx";
import { ViewHostContext } from "../src/host.ts";

const config: DetailSpec = {
  header: {
    title: "data.title",
    subtitle: { fields: ["data.kind", "data.where"], separator: " · " },
    badges: ["data.status"],
  },
  strip: [
    { type: "stat_row", stats: [{ field: "data.rating", label: "Rating", renderer: "rating", max: 5 }] },
  ],
  edits: [
    { field: "data.kind", label: "Kind", kind: "choice", options: ["food", "sight"], required: true },
    { field: "data.status", label: "Status", kind: "choice", options: ["want to go", "been"] },
    { field: "data.rating", label: "Rating", kind: "rating", max: 5 },
    { field: "data.opened", label: "Opened", kind: "date" },
    { field: "data.birthday", label: "Birthday", kind: "date", yearly: true },
  ],
  main: [
    {
      type: "key_value",
      fields: [
        { field: "data.opened", label: "Opened", renderer: "date" },
        { field: "data.birthday", label: "Birthday", renderer: "date" },
      ],
    },
  ],
};
const FULL = {
  title: "Pier",
  kind: "food",
  where: "Bristol",
  status: "want to go",
  rating: 3,
  opened: "2026-05-01",
  birthday: "--12-31",
};

const patch = vi.fn();
const notify = vi.fn();
beforeEach(() => {
  patch.mockReset().mockResolvedValue({ ok: true });
  notify.mockReset();
});

/** Changes the note from elsewhere. */
let write: (values: Record<string, unknown>) => void;

/** A page whose note changes as it is saved. */
function Page({ first = FULL, spec = config }: { first?: Record<string, unknown>; spec?: DetailSpec }) {
  const [data, setData] = useState<Record<string, unknown>>(first);
  write = (values) => setData((now) => ({ ...now, ...values }));
  return (
    <ViewHostContext value={{ Markdown: ({ value }) => value, words: (p) => p, notify }}>
      <DetailPageRenderer
        data={{ id: "a", type: "place", data }}
        config={spec}
        patchField={async (field, value) => {
          const result = await patch(field, value);
          if (result.ok) setData((now) => ({ ...now, [field.slice(5)]: value ?? undefined }));
          return result;
        }}
        now={new Date("2026-12-06T12:00:00Z")}
        timeZone="UTC"
      />
    </ViewHostContext>
  );
}
const choose = (name: string, value: string) =>
  fireEvent.change(screen.getByRole("combobox", { name }), { target: { value } });
const star = (n: number) => {
  const el = screen.getByRole("slider", { name: "Rating" }).querySelector(`[data-star="${n}"]`);
  if (el) fireEvent.click(el);
};
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("setting a field on its page", () => {
  it("changes a choice where it stands, in the line under the title too", async () => {
    render(<Page />);
    choose("Status", "been");
    choose("Kind", "sight");
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    expect(patch.mock.calls).toEqual([
      ["data.status", "been"],
      ["data.kind", "sight"],
    ]);
    expect(screen.getByText("sight").closest("p")).toHaveTextContent("sight");
    // What the type requires can't be taken away.
    expect(screen.getByRole("combobox", { name: "Kind" })).not.toHaveTextContent("None");
  });

  it("says a choice among the facts as its menu does, in one table when nothing stands between them", () => {
    const facts = (...names: string[]) => ({
      type: "key_value" as const,
      fields: names.map((name) => ({ field: `data.${name}` as const, label: `The ${name}` })),
    });
    const spec: DetailSpec = {
      ...config,
      main: [facts("status"), { type: "tag_list", title: "With", field: "data.with" }, facts("where")],
    };
    const table = (label: string) => screen.getByText(label).closest("dl");
    const { unmount } = render(<Page spec={spec} />);
    expect(table("The status")).toBe(table("The where"));
    expect(screen.getByText("want to go", { selector: "dd span" })).toHaveClass("first-letter:uppercase");
    unmount();
    render(<Page spec={spec} first={{ ...FULL, with: ["Sam"] }} />);
    expect(table("The status")).not.toBe(table("The where"));
  });

  it("sets a rating in one press", async () => {
    render(<Page />);
    fireEvent.keyDown(screen.getByRole("slider", { name: "Rating" }), { key: "5" });
    await waitFor(() => expect(patch).toHaveBeenCalledWith("data.rating", 5));
  });

  it("takes a rating away with its last star, unless there must be one", async () => {
    const third = () => {
      const star = screen.getByRole("slider", { name: "Rating" }).querySelector('[data-star="3"]');
      if (star) fireEvent.click(star);
    };
    const required = config.edits?.map((e) => (e.kind === "rating" ? { ...e, required: true as const } : e));
    const { unmount } = render(<Page spec={{ ...config, edits: required }} />);
    third();
    expect(patch).not.toHaveBeenCalled();
    unmount();
    render(<Page />);
    third();
    await waitFor(() => expect(patch.mock.calls).toEqual([["data.rating", null]]));
  });

  it("makes half a star a whole one before it takes it away", async () => {
    render(<Page first={{ ...FULL, rating: 2.5 }} />);
    const star = screen.getByRole("slider", { name: "Rating" }).querySelector('[data-star="3"]');
    if (star) fireEvent.click(star);
    await waitFor(() => expect(patch.mock.calls).toEqual([["data.rating", 3]]));
  });

  it("asks about what the note says now when it changes under an open form", () => {
    render(<Page first={{ ...FULL, birthday: undefined }} />);
    press(/^Change opened/);
    act(() => write({ opened: "2026-07-08" }));
    expect(screen.getByLabelText("Opened")).toHaveValue("2026-07-08");
    choose("Add birthday", "data.birthday");
    act(() => write({ birthday: "1990-12-30" }));
    expect(screen.queryByLabelText("Day")).toBeNull();
    expect(screen.getByRole("button", { name: /^Change birthday/ })).toHaveTextContent("1990");
  });

  it("changes a date in a form that gives the focus back", async () => {
    render(<Page />);
    press(/^Change opened/);
    const input = screen.getByLabelText("Opened");
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.getByRole("button", { name: /^Change opened/ })).toHaveFocus();
    press(/^Change opened/);
    fireEvent.change(screen.getByLabelText("Opened"), { target: { value: "2026-06-02" } });
    press("Set");
    await waitFor(() => expect(patch).toHaveBeenCalledWith("data.opened", "2026-06-02"));
    expect(await screen.findByText("Jun 2, 2026")).toBeInTheDocument();
  });

  it("keeps the year of a birthday unknown, or takes one", async () => {
    render(<Page />);
    press(/^Change birthday/);
    expect(screen.getByLabelText("Year, if you know it")).toHaveValue(null);
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "30" } });
    press("Set");
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith("data.birthday", "--12-30"));
    press(/^Change birthday/);
    fireEvent.change(screen.getByLabelText("Year, if you know it"), { target: { value: "1990" } });
    press("Set");
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith("data.birthday", "1990-12-30"));
  });

  it("does not save a day that isn't there", () => {
    const form = (month: string, day: string, year = "") => {
      const data = new FormData();
      for (const [name, value] of Object.entries({ month, day, year })) data.set(name, value);
      return dayOf(data);
    };
    expect([form("02", "30"), form("02", "29"), form("02", "29", "2026")]).toEqual(["", "--02-29", ""]);
    render(<Page />);
    press(/^Change birthday/);
    fireEvent.change(screen.getByLabelText("Birthday"), { target: { value: "02" } });
    press("Set");
    expect(patch).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Day")).toBeInTheDocument();
  });

  it("goes back to what the note says when it can't be saved, and says why", async () => {
    patch.mockResolvedValue({ ok: false, message: "No." });
    render(<Page first={{ ...FULL, rating: undefined }} />);
    choose("Status", "been");
    await waitFor(() => expect(notify).toHaveBeenCalledWith("No."));
    expect(screen.getByRole("combobox", { name: "Status" })).toHaveValue("want to go");
    choose("Add rating", "data.rating");
    star(4);
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(2));
  });

  it("is only a page without a way to save", () => {
    render(
      <DetailPageRenderer
        data={{ id: "a", type: "place", data: { title: "Pier", status: "been" } }}
        config={config}
        now={new Date()}
        timeZone="UTC"
      />,
    );
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByText(/^Add/)).toBeNull();
  });
});

describe("adding what the note has nothing for", () => {
  it("offers each missing field, and is gone when there are none", async () => {
    render(<Page first={{ title: "Pier", kind: "food" }} />);
    choose("Add detail", "data.status");
    choose("Status", "been");
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith("data.status", "been"));
    choose("Add detail", "data.rating");
    star(4);
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith("data.rating", 4));
    choose("Add detail", "data.opened");
    fireEvent.change(screen.getByLabelText("Opened"), { target: { value: "2026-06-02" } });
    press("Set");
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith("data.opened", "2026-06-02"));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Add birthday" })).toHaveFocus());
    choose("Add birthday", "data.birthday");
    fireEvent.change(screen.getByLabelText("Birthday"), { target: { value: "03" } });
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "9" } });
    press("Set");
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith("data.birthday", "--03-09"));
    // The button is gone with the last of them: the focus is on what it added.
    await waitFor(() => expect(screen.getByRole("button", { name: /^Change birthday/ })).toHaveFocus());
    expect(screen.queryByText(/^Add/)).toBeNull();
  });

  it("has the focus when a field is taken away", async () => {
    render(<Page />);
    const status = screen.getByRole("combobox", { name: "Status" });
    status.focus();
    fireEvent.change(status, { target: { value: "" } });
    await waitFor(() => expect(patch).toHaveBeenCalledWith("data.status", null));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Add status" })).toHaveFocus());
    press(/^Change opened/);
    press("Clear");
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith("data.opened", null));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Add detail" })).toHaveFocus());
  });
});
