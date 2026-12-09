import type { ReactNode } from "react";
import { BrandMark } from "@/components/app/brand-mark";
import { cn } from "@/lib/utils";

/**
 * Layout shared by sign-in, sign-up and the OAuth consent screen: the bay-green binding (the notebook's
 * cloth cover) carries the wordmark and one sentence about the product; the form sits on paper beside it (below the
 * wordmark on phones). No card chrome: the page is the form.
 */
export function AuthShell({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="grid min-h-svh flex-1 lg:grid-cols-[minmax(22rem,5fr)_minmax(0,7fr)]">
      <aside className="hidden flex-col justify-between bg-binding p-12 text-binding-foreground lg:flex xl:p-16">
        <BrandMark className="self-start" />
        <div>
          <p className="max-w-[17ch] text-balance font-heading text-[2.75rem] leading-[1.06] tracking-[-0.02em]">
            What your assistant remembers, filed where you can check it.
          </p>
          <p className="mt-6 max-w-[40ch] text-base text-binding-muted">
            People, recipes and anything else you ask it to keep become records you can browse, edit and undo.
          </p>
        </div>
        <p className="max-w-[44ch] text-binding-muted text-xs">
          Every change is kept in a history, and nothing is overwritten or archived without your approval.
        </p>
      </aside>
      <div className="flex flex-col items-center px-5 py-10 sm:justify-center sm:py-16">
        <div className="w-full max-w-[24rem]">
          <BrandMark className="mb-12 text-primary lg:hidden" />
          <h1 className={cn("t-page", title.length > 24 && "text-[1.75rem] leading-[1.15]")}>{title}</h1>
          {description ? <p className="t-lead mt-3">{description}</p> : null}
          <div className="mt-8">{children}</div>
          {footer ? (
            <div className="mt-8 border-rule border-t pt-5 text-muted-foreground">{footer}</div>
          ) : null}
        </div>
      </div>
    </main>
  );
}
