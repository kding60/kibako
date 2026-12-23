import { hydrateRoot } from "react-dom/client";
import type { SitePage } from "./model.ts";
import { Site } from "./page.tsx";

const root = document.getElementById("root");
const data = document.getElementById("page")?.textContent;
if (root && data) hydrateRoot(root, <Site page={JSON.parse(data) as SitePage} />);
