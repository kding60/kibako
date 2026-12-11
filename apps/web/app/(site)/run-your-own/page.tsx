import type { Metadata } from "next";
import { buttonVariants } from "@/components/ui/button";
import { DEPLOY_URL, REPO_URL, SELF_HOST_URL } from "@/lib/links";
import { getEnv } from "@/lib/server/env";
import { cn } from "@/lib/utils";
import { External } from "../_lib/external";
import { SECTION } from "../_lib/frame";

/**
 * "Run your own": the short version of docs/self-hosting.md, on the showcase itself. One primary
 * action (deploy to Vercel) and its four steps; the other setups and the reference stay on GitHub.
 *
 * `force-dynamic`: the layout reads the runtime environment (is the demo on?).
 */
export const dynamic = "force-dynamic";

const TITLE = "Run your own Kibako";
const DESCRIPTION =
  "Your own copy of Kibako, with your notes in a database you own. One click sets it up on a free Vercel account.";

export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(getEnv().APP_URL),
    title: { absolute: TITLE },
    description: DESCRIPTION,
    robots: { index: true, follow: true },
    alternates: { canonical: "/run-your-own" },
    openGraph: {
      type: "website",
      url: "/run-your-own",
      siteName: "Kibako",
      title: TITLE,
      description: DESCRIPTION,
      images: [{ url: "/landing/og.jpg", width: 1200, height: 630, alt: "Kibako's home page" }],
    },
  };
}

const SETUPS = [
  {
    title: "On Vercel",
    note: "Recommended",
    need: "A free Vercel account. No server to look after.",
    works: "Every assistant, including web and phone apps.",
    involves: "Click Deploy, fill in two secrets, then create your account.",
    link: { href: "#on-vercel", label: "The four steps", external: false },
  },
  {
    title: "Your own server",
    need: "A machine that stays on, Postgres 16 or later, and a domain or tunnel.",
    works: "Every assistant, as long as it has a public https:// address.",
    involves: "Build it with pnpm, point it at Postgres, set up the tables, and put HTTPS in front.",
    link: { href: `${SELF_HOST_URL}#your-own-server`, label: "Server guide on GitHub", external: true },
  },
  {
    title: "Just your laptop",
    need: "Node 22 and pnpm.",
    works: "Assistants on that laptop, such as Claude Code, Cursor or VS Code.",
    involves: "Clone the repository, start the built-in database, then the app. No Docker.",
    link: { href: `${REPO_URL}#run-it-locally`, label: "Laptop steps on GitHub", external: true },
  },
];

function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="whitespace-nowrap rounded-sm bg-muted px-1.5 py-0.5 font-mono text-[0.875em]">
      {children}
    </code>
  );
}

const STEPS: { title: string; body: React.ReactNode }[] = [
  {
    title: "Deploy to Vercel",
    body: (
      <>
        Choose{" "}
        <External href={DEPLOY_URL} className="link text-foreground">
          Deploy to Vercel
        </External>{" "}
        and sign in with GitHub. Vercel copies Kibako into your GitHub account and sets up a database and a
        private store for recipe photos.
      </>
    ),
  },
  {
    title: "Fill in two secrets",
    body: (
      <>
        <Code>BETTER_AUTH_SECRET</Code> signs your sessions and <Code>CRON_SECRET</Code> guards the daily
        photo clean-up. Any random text works: on a Mac or Linux, run <Code>openssl rand -base64 32</Code>{" "}
        once for each.
      </>
    ),
  },
  {
    title: "Wait for the build",
    body: "It sets up the database, then the app. This takes a few minutes.",
  },
  {
    title: "Claim it straight away",
    body: "Open your site and create your account. The first account owns this Kibako and sign-up closes. Then connect your assistant from Settings.",
  },
];

export default function RunYourOwnPage() {
  return (
    <>
      <section
        aria-labelledby="hero-heading"
        className="flex flex-col items-center pt-10 text-center sm:pt-20"
      >
        <h1 id="hero-heading" className="t-display max-w-[18ch] text-balance">
          Run your own Kibako
        </h1>
        <p className="t-lead mt-5 max-w-[46ch] text-balance">
          Your own copy, with your notes in a database you own.
        </p>
        <div className="mt-8">
          <External href={DEPLOY_URL} className={buttonVariants({ size: "lg" })}>
            Deploy to Vercel
          </External>
        </div>
        <p className="mt-5 max-w-[64ch] text-balance text-muted-foreground text-sm">
          Free on Vercel&apos;s Hobby plan, with a Neon database and Vercel Blob for photos.
        </p>
      </section>

      <section aria-labelledby="setups-heading" className={SECTION}>
        <h2 id="setups-heading" className="t-section">
          Pick a setup
        </h2>
        <ul className="mt-8 grid gap-6 lg:grid-cols-3">
          {SETUPS.map((s) => (
            <li
              key={s.title}
              className={cn(
                "flex flex-col rounded-lg border p-6",
                // The recommended setup is the card pulled forward; the others sit on the paper.
                s.note
                  ? "border-rule bg-card shadow-(--shadow-card) dark:border-foreground/15"
                  : "border-rule",
              )}
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="t-title">{s.title}</h3>
                {s.note ? (
                  <span className="rounded-sm bg-primary/10 px-1.5 py-0.5 font-semibold text-primary text-xs">
                    {s.note}
                  </span>
                ) : null}
              </div>
              <dl className="mt-4 flex-1 space-y-3 text-sm">
                <div>
                  <dt className="font-semibold">You need</dt>
                  <dd className="mt-0.5 text-muted-foreground">{s.need}</dd>
                </div>
                <div>
                  <dt className="font-semibold">Works with</dt>
                  <dd className="mt-0.5 text-muted-foreground">{s.works}</dd>
                </div>
                <div>
                  <dt className="font-semibold">What&apos;s involved</dt>
                  <dd className="mt-0.5 text-muted-foreground">{s.involves}</dd>
                </div>
              </dl>
              <p className="mt-5 text-sm">
                {s.link.external ? (
                  <External href={s.link.href} className="link font-semibold">
                    {s.link.label}
                  </External>
                ) : (
                  <a href={s.link.href} className="link font-semibold">
                    {s.link.label}
                  </a>
                )}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="on-vercel"
        className={cn(SECTION, "grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.4fr)]")}
      >
        <div>
          <h2 id="on-vercel" className="t-section scroll-mt-8">
            On Vercel, in four steps
          </h2>
          <p className="mt-3 max-w-[40ch] text-muted-foreground">
            Updating, photo clean-up, passkeys, backups and running it elsewhere are all in the{" "}
            <External href={SELF_HOST_URL} className="link text-foreground">
              full guide on GitHub
            </External>
            .
          </p>
        </div>
        <ol className="max-w-[44rem] divide-y divide-rule">
          {STEPS.map((step, i) => (
            <li key={step.title} className="flex gap-5 py-6 first:pt-0">
              <span
                aria-hidden
                className="flex size-8 shrink-0 items-center justify-center rounded-full border border-rule font-heading text-base"
              >
                {i + 1}
              </span>
              <div>
                <h3 className="t-title">{step.title}</h3>
                <p className="mt-1.5 max-w-[56ch] text-muted-foreground">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
