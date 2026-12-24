import type { ViewHost } from "@core/views";
import { hydrateRoot } from "react-dom/client";
import type { SitePage } from "./model.ts";
import { Site } from "./page.tsx";
import { proseClass } from "./prose.ts";

/**
 * Prose is in the page already, written by the build, and never changes. Saying it has unknown HTML
 * makes React leave it alone, so readers don't download a markdown parser (a third of the script).
 */
const Prose: ViewHost["Markdown"] = ({ className }) => (
  <div
    className={proseClass(className)}
    suppressHydrationWarning
    // biome-ignore lint/security/noDangerouslySetInnerHtml: always empty; React keeps what is there
    dangerouslySetInnerHTML={{ __html: "" }}
  />
);

const root = document.getElementById("root");
const data = document.getElementById("page")?.textContent;
if (root && data) hydrateRoot(root, <Site page={JSON.parse(data) as SitePage} Markdown={Prose} />);
