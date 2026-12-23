export type SidebarKind = "kibako" | "folders";

const LABELS: Record<SidebarKind, string> = { kibako: "Kibako", folders: "Folders" };

/** "Kibako | Folders", in the same place at the top of both sidebars. Does nothing where it already is. */
export function addSidebarSwitch(
  view: HTMLElement,
  current: SidebarKind,
  choose: (kind: SidebarKind) => void,
): void {
  if (view.querySelector(".kibako-switch")) return;
  // Above the folder list's own row of buttons, or above the rail.
  const below = view.querySelector(":scope > .nav-header, :scope > .view-content");
  if (!below) return;
  const el = createDiv({ cls: "kibako-switch", attr: { role: "group", "aria-label": "Sidebar" } });
  for (const kind of ["kibako", "folders"] as const) {
    el.createEl("button", {
      text: LABELS[kind],
      attr: { type: "button", "aria-pressed": String(kind === current) },
    }).addEventListener("click", () => {
      if (kind !== current) choose(kind);
    });
  }
  below.before(el);
}

export function focusSidebarSwitch(view: HTMLElement): void {
  view.querySelector<HTMLElement>('.kibako-switch [aria-pressed="true"]')?.focus();
}
