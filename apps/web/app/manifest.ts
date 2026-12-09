import type { MetadataRoute } from "next";

/** Web app manifest: lets the dashboard be added to a home screen with its own name and colours. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Kibako",
    short_name: "Kibako",
    description: "Structured notes your AI assistant keeps for you: people, recipes and more.",
    start_url: "/",
    display: "standalone",
    // Oat paper (the page) and the bay-green binding (the icon's field).
    background_color: "#f5f0e6",
    theme_color: "#f5f0e6",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
