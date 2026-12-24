import { prerender } from "react-dom/static";
import { Markdown } from "./markdown.tsx";
import type { SitePage } from "./model.ts";
import { Site } from "./page.tsx";

/** The page as HTML, complete without scripts. */
export async function render(page: SitePage): Promise<string> {
  const { prelude } = await prerender(<Site page={page} Markdown={Markdown} />, {
    // One piece: otherwise long pages are put together by inline scripts, which the page's policy refuses.
    progressiveChunkSize: Number.POSITIVE_INFINITY,
  });
  return new Response(prelude).text();
}
