/** Where Kibako lives in public: the landing page, the demo and the docs link here. */
export const REPO_URL = "https://github.com/kding60/kibako";

/** The full self-hosting guide on GitHub: every setup, photo storage, backups. */
export const SELF_HOST_URL = `${REPO_URL}/blob/main/docs/self-hosting.md`;

/** "Run your own": the showcase's own page, the short version of the guide. */
export const RUN_YOUR_OWN_PATH = "/run-your-own";

/** Where people say they'd rather not run it themselves (the signal for a hosted version). */
export const HOSTED_INTEREST_URL = `${REPO_URL}/discussions`;

const DEPLOY_PARAMS: [string, string][] = [
  ["repository-url", REPO_URL],
  ["project-name", "kibako"],
  ["repository-name", "kibako"],
  ["root-directory", "apps/web"],
  ["build-command", "pnpm run vercel-build"],
  ["env", "BETTER_AUTH_SECRET,CRON_SECRET"],
  [
    "envDescription",
    "Two random secrets: BETTER_AUTH_SECRET signs your sessions, CRON_SECRET guards the daily photo clean-up. Make each with: openssl rand -base64 32",
  ],
  ["envLink", `${SELF_HOST_URL}#one-click-on-vercel`],
  [
    "stores",
    JSON.stringify([
      { type: "integration", integrationSlug: "neon", productSlug: "neon", protocol: "storage" },
      { type: "blob", access: "private" },
    ]),
  ],
];

/**
 * Vercel's clone flow: copies the repository, creates a Neon database and a private Blob store, asks
 * for the two secrets. README.md and docs/self-hosting.md carry the same URL (a test keeps them in step).
 */
export const DEPLOY_URL = `https://vercel.com/new/clone?${DEPLOY_PARAMS.map(
  ([k, v]) => `${k}=${encodeURIComponent(v)}`,
).join("&")}`;
