// Follows the reader's light or dark setting. Loaded before the page draws.
const dark = matchMedia("(prefers-color-scheme: dark)");
const apply = () => {
  document.documentElement.className = dark.matches ? "theme-dark" : "theme-light";
};
dark.addEventListener("change", apply);
apply();
