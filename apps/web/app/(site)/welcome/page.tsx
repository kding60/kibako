import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { WelcomeMark, type WelcomeMarkVariant } from "@/components/app/spot-illustration";
import { buttonVariants } from "@/components/ui/button";
import { getEnv } from "@/lib/server/env";
import { parseTheme, THEME_COOKIE, type Theme } from "@/lib/theme";
import { Carousel } from "../_lib/carousel";
import { FRAME, SECTION } from "../_lib/frame";

/**
 * The landing page of a server with the demo on: `/` for a visitor without a session cookie is
 * rewritten here (next.config.ts); the layout sends everyone else to sign-in. One primary action:
 * look around the demo. Running your own is the second step, on /run-your-own.
 *
 * `force-dynamic`: `demoEnabled()` reads the runtime environment; never bake it in at build time.
 */
export const dynamic = "force-dynamic";

const TITLE = "Kibako: a second brain your AI assistant keeps for you";
const DESCRIPTION =
  "Your AI assistant files people, recipes and more as records you can browse, edit and undo. Self-hosted: run your own copy, with your notes in a database you own.";

export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(getEnv().APP_URL),
    title: { absolute: TITLE },
    description: DESCRIPTION,
    // The public face of the showcase: unlike the rest of the app, this page belongs in an index.
    robots: { index: true, follow: true },
    alternates: { canonical: "/" },
    openGraph: {
      type: "website",
      url: "/",
      siteName: "Kibako",
      title: TITLE,
      description: DESCRIPTION,
      images: [{ url: "/landing/og.jpg", width: 1200, height: 630, alt: "Kibako's home page" }],
    },
    twitter: {
      card: "summary_large_image",
      title: TITLE,
      description: DESCRIPTION,
      images: ["/landing/og.jpg"],
    },
  };
}

const POINTS: { mark: WelcomeMarkVariant; title: string; body: string }[] = [
  {
    mark: "file",
    title: "Your assistant files, you check",
    body: "Mention something in a chat and your assistant files it in the right place: a friend's birthday and gift ideas, a recipe with its steps.",
  },
  {
    mark: "bridge",
    title: "Works with your assistant",
    body: "Any assistant that supports MCP can connect, such as Claude, ChatGPT, Cursor or VS Code. You approve each one the first time.",
  },
  {
    mark: "keep",
    title: "Yours to keep",
    body: "You run your own copy, and your notes stay in a database you own. Setting one up takes a few clicks.",
  },
];

interface Shot {
  light: string;
  dark: string;
  width: number;
  height: number;
  /** Width descriptors for the wide image, light and dark. */
  srcSet?: { light: string; dark: string };
  sizes?: string;
  /** A narrower crop for phones (below 40rem), light and dark. */
  phone?: { light: string; dark: string; width: number; height: number };
}

/**
 * One picture, light or dark, phone or wide: the browser downloads only the one it shows. An explicit
 * theme (the `theme` cookie) picks its twin on the server; "system" leaves it to the browser.
 */
function Screenshot({
  shot,
  theme,
  alt,
  priority,
}: {
  shot: Shot;
  theme: Theme;
  alt: string;
  priority?: boolean;
}) {
  const phone = "(max-width: 39.99rem)";
  const darkOs = "(prefers-color-scheme: dark)";
  const fallback: "light" | "dark" = theme === "dark" ? "dark" : "light";
  const phoneVariants: ("light" | "dark")[] = theme === "system" ? ["dark", "light"] : [fallback];
  return (
    <picture>
      {shot.phone
        ? phoneVariants.map((v) => (
            <source
              key={`phone-${v}`}
              media={theme === "system" && v === "dark" ? `${phone} and ${darkOs}` : phone}
              srcSet={shot.phone?.[v]}
              width={shot.phone?.width}
              height={shot.phone?.height}
            />
          ))
        : null}
      {theme === "system" ? (
        <source media={darkOs} srcSet={shot.srcSet?.dark ?? shot.dark} sizes={shot.sizes} />
      ) : null}
      <img
        src={shot[fallback]}
        srcSet={shot.srcSet?.[fallback]}
        sizes={shot.sizes}
        alt={alt}
        width={shot.width}
        height={shot.height}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
        className="block h-auto w-full"
      />
    </picture>
  );
}

const HOME: Shot = {
  light: "/landing/home-1570.webp",
  dark: "/landing/home-dark-1570.webp",
  srcSet: {
    light: "/landing/home-800.webp 800w, /landing/home-1570.webp 1570w",
    dark: "/landing/home-dark-800.webp 800w, /landing/home-dark-1570.webp 1570w",
  },
  sizes: "(min-width: 72rem) 70rem, 100vw",
  width: 1570,
  height: 886,
  phone: { light: "/landing/coming-up.webp", dark: "/landing/coming-up-dark.webp", width: 380, height: 540 },
};

/** A content-area capture (no sidebar: the home shot shows it) at 1270 and 800 wide, with a phone crop. */
function contentShot(
  name: string,
  height: number,
  phone: { width: number; height: number },
  sizes: string,
): Shot {
  const at = (v: string) => `/landing/${name}${v}`;
  return {
    light: at("-1270.webp"),
    dark: at("-dark-1270.webp"),
    srcSet: {
      light: `${at("-800.webp")} 800w, ${at("-1270.webp")} 1270w`,
      dark: `${at("-dark-800.webp")} 800w, ${at("-dark-1270.webp")} 1270w`,
    },
    sizes,
    width: 1270,
    height,
    phone: {
      light: at("-phone.webp"),
      dark: at("-dark-phone.webp"),
      width: phone.width,
      height: phone.height,
    },
  };
}

/** Carousel slides, one per pack: a whole record at one size, with a taller phone crop that stays legible. */
const packShot = (name: string) =>
  contentShot(`pack-${name}`, 970, { width: 480, height: 648 }, "(min-width: 64rem) 48rem, 85vw");

const KEEPS = [
  {
    title: "Recipes",
    body: "Every dish you cook or want to try: ingredients that scale with the servings, the method step by step, and your own tweaks beside it. Cooking mode keeps the screen awake.",
    shot: packShot("recipes"),
    alt: "Weeknight Pad Thai: a photo, prep and cook times, nutrition per serving, ingredients for two, the method, and your tweaks in a note beside it.",
  },
  {
    title: "People",
    body: "Friends and family: what you said you'd do for them, their birthday and gift ideas, and what you talked about.",
    shot: packShot("people"),
    alt: "Priya Raman's page: a training plan you said you'd send her, her birthday with two gift ideas, past conversations, and things to remember about her.",
  },
];

/** The suggested-change review and a record's history: same width, so the pair lines up. */
const SAFETY = [
  {
    title: "Changes wait for you",
    body: "Your assistant can add freely. When it wants to change or remove something you already have, the suggestion waits for you in Suggestions: you see exactly what would change, then approve, edit or reject it.",
    shot: contentShot("inbox", 620, { width: 460, height: 275 }, "(min-width: 64rem) 42rem, 100vw"),
    alt: "A suggested edit in Suggestions: a person's location from Berlin to Lisbon, the old value struck through, with Approve, Edit and approve, and Reject.",
  },
  {
    title: "Every change can be undone",
    body: "Each record keeps its history: who changed it, you or your assistant, and what it was before. Revert any change, and undo the revert too.",
    shot: contentShot("history", 710, { width: 680, height: 255 }, "(min-width: 64rem) 42rem, 100vw"),
    alt: "A record's history: a change by Claude that you approved, with the old values struck through above the new ones and a Revert to before this button.",
  },
];

export default async function WelcomePage() {
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <>
      <section
        aria-labelledby="hero-heading"
        className="flex flex-col items-center pt-10 pb-12 text-center sm:pt-20 sm:pb-16"
      >
        <h1 id="hero-heading" className="t-display max-w-[20ch] text-balance">
          A second brain your AI assistant keeps for you.
        </h1>
        <p className="t-lead mt-5 max-w-[46ch] text-balance">
          Tell your assistant about a friend&apos;s news or a recipe you loved. Kibako files it as a tidy
          record you can browse, edit and undo.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          {/* A plain anchor, not next/link: `/demo` starts a session, and a prefetch must never do that. */}
          <a href="/demo" rel="nofollow" className={buttonVariants({ size: "lg" })}>
            Look around the demo
          </a>
          <Link href="/run-your-own" className={buttonVariants({ variant: "outline", size: "lg" })}>
            Run your own
          </Link>
        </div>
      </section>

      <figure className={FRAME}>
        <Screenshot
          shot={HOME}
          theme={theme}
          priority
          alt="Kibako's home page: promises you made and birthdays coming up, with changes waiting for your review."
        />
      </figure>

      {/* No rule: the points read as the home shot's caption. */}
      <section aria-labelledby="how-heading" className="mt-14 sm:mt-16">
        <h2 id="how-heading" className="sr-only">
          How it works
        </h2>
        <div className="grid gap-x-12 gap-y-8 lg:grid-cols-3">
          {POINTS.map((p) => (
            <div key={p.title}>
              <WelcomeMark variant={p.mark} className="mb-3" />
              <h3 className="t-title">{p.title}</h3>
              <p className="mt-2 max-w-[52ch] text-muted-foreground">{p.body}</p>
            </div>
          ))}
        </div>
      </section>

      <div className={SECTION}>
        <h2 className="t-section">What it keeps</h2>
        <div className="mt-6">
          <Carousel
            label="What it keeps"
            slides={KEEPS.map((k) => ({
              title: k.title,
              body: k.body,
              image: <Screenshot shot={k.shot} theme={theme} alt={k.alt} />,
            }))}
          />
        </div>
      </div>

      <section aria-labelledby="safety-heading" className={SECTION}>
        <h2 id="safety-heading" className="t-section">
          Nothing is lost without you
        </h2>
        <div className="mt-8 space-y-14 sm:space-y-20">
          {SAFETY.map((s) => (
            <div
              key={s.title}
              className="grid items-start gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.4fr)]"
            >
              <div className="lg:pt-2">
                <h3 className="t-title">{s.title}</h3>
                <p className="mt-2 max-w-[40ch] text-pretty text-muted-foreground">{s.body}</p>
              </div>
              <figure className={FRAME}>
                <Screenshot shot={s.shot} theme={theme} alt={s.alt} />
              </figure>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
