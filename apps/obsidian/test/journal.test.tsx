// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Host } from "../src/ui.tsx";

const { Journal } = await import("../src/journal.tsx");

afterEach(cleanup);

it("has its month only when asked for, and none to ask for without Daily notes", () => {
  const showCalendar = vi.fn();
  const at = (calendarShown: boolean, month: string | null) => (
    <Journal
      host={{ calendarShown, showCalendar } as unknown as Host}
      entries={[]}
      more={false}
      headings={[]}
      heading={null}
      choose={() => {}}
      showMore={() => {}}
      month={month === null ? null : { month, firstWeekday: 0, written: new Map() }}
      showMonth={() => {}}
    />
  );
  const { rerender } = render(at(false, "2026-12"));
  expect(screen.queryByRole("table")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Calendar", expanded: false }));
  expect(showCalendar).toHaveBeenLastCalledWith(true);
  rerender(at(true, "2026-12"));
  expect(screen.getByRole("table")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Calendar", expanded: true }));
  expect(showCalendar).toHaveBeenLastCalledWith(false);
  rerender(at(true, null));
  expect(screen.queryByRole("button", { name: "Calendar" })).toBeNull();
  expect(screen.queryByRole("table")).toBeNull();
});
