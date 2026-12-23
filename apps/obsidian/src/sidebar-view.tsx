import type { ReactNode } from "react";
import { BrandMark } from "@/components/app/brand-mark";
import { cn } from "@/lib/utils";
import { Icon, KIBAKO_ICON } from "./icon.tsx";
import { ReactView } from "./react-view.tsx";
import { collectionHref, HOME_HREF, type Host, SUGGESTIONS_HREF } from "./ui.tsx";

export const SIDEBAR_VIEW = "kibako-sidebar";

/** The web app's rail in Obsidian's left sidebar, in place of the folders. */
export class SidebarView extends ReactView {
  override navigation = false;

  getViewType(): string {
    return SIDEBAR_VIEW;
  }

  getDisplayText(): string {
    return "Kibako";
  }

  override getIcon(): string {
    return KIBAKO_ICON;
  }

  protected draw(host: Host): ReactNode {
    return <Sidebar host={host} />;
  }
}

const ITEM =
  "kibako-rail-item flex h-9 w-full items-center gap-3 rounded-md px-2.5 text-left text-sidebar-foreground/85 text-sm outline-none transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring";

function Item({
  href,
  icon,
  current,
  children,
}: {
  href: string;
  icon: string;
  current: boolean;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      aria-current={current ? "page" : undefined}
      className={cn(
        ITEM,
        current && "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-(--shadow-card)",
      )}
    >
      <Icon name={icon} className={current ? undefined : "opacity-80"} />
      {children}
    </a>
  );
}

function Sidebar({ host }: { host: Host }) {
  const { store, current } = host;
  const waiting = store.suggestions.length;
  return (
    <nav aria-label="Kibako" className="flex min-h-full flex-col px-3 pt-3 pb-3 text-sidebar-foreground">
      <div className="px-2.5 pb-5">
        <BrandMark />
      </div>
      <div className="flex flex-col gap-px">
        <Item href={HOME_HREF} icon="house" current={current === "home"}>
          Home
        </Item>
        <Item href={SUGGESTIONS_HREF} icon="inbox" current={current === "suggestions"}>
          <span className="flex-1">Suggestions</span>
          {waiting > 0 ? (
            <span className="tabular min-w-5 rounded-full bg-pending px-1.5 text-center font-semibold text-[0.75rem] text-pending-ink leading-5">
              {waiting}
              <span className="sr-only"> waiting for review</span>
            </span>
          ) : null}
        </Item>
      </div>
      <h2 className="mt-6 px-2.5 pb-1.5 font-medium text-rail-muted text-xs">Collections</h2>
      <ul className="flex flex-col gap-px">
        {store.collections().map(({ type, files }) => (
          <li key={type.id} className="group/type relative">
            <Item href={collectionHref(type)} icon={type.icon} current={current === `type:${type.id}`}>
              <span className="min-w-0 flex-1 truncate">{type.name}</span>
              <span className="tabular text-rail-muted text-xs group-focus-within/type:opacity-0 group-hover/type:opacity-0">
                {files.length}
              </span>
            </Item>
            {/* Beside the link, not in it: the count gives way to "add one" under the pointer. */}
            <button
              type="button"
              aria-label={`New ${type.noun}`}
              onClick={() => host.newNoteOf(type)}
              className="kibako-rail-add absolute top-1 right-1 flex size-7 items-center justify-center rounded-md text-rail-muted opacity-0 outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sidebar-ring group-hover/type:opacity-100"
            >
              <Icon name="plus" />
            </button>
          </li>
        ))}
      </ul>
      {store.types.size === 0 ? (
        <p className="px-2.5 text-rail-muted text-sm">No types yet. Add one to the _types folder.</p>
      ) : null}
      <div className="mt-auto flex flex-col gap-px pt-6">
        <button type="button" onClick={host.newNote} className={ITEM}>
          <Icon name="square-pen" className="opacity-80" />
          New note
        </button>
        <button type="button" onClick={host.openSettings} className={ITEM}>
          <Icon name="settings" className="opacity-80" />
          Settings
        </button>
      </div>
    </nav>
  );
}
