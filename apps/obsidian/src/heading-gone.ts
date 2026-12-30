// What a section of the type loses when the person gives it another heading.
import type { VaultType } from "@core/vault";

type Source = Readonly<Record<string, string>>;

const linesOf = (words = "") =>
  words.split("\n").filter((line) => line.trim() !== "" && !/^##[ \t]/.test(line));

/** What to tell the person after they wrote in a note; null when what they moved still does what it did. */
export function headingGone({ sections }: VaultType, was: Source, is: Source): string | null {
  for (const section of sections) {
    const field = `data.${section.key}`;
    const here = new Set(linesOf(is[field]));
    const gone = linesOf(was[field]).filter((line) => !here.has(line));
    if (gone.length === 0) continue;
    /** Where those lines are now, and were not before. */
    const to = Object.keys(is).find((other) => {
      if (other === field || other === `${field}_text`) return false;
      const before = new Set(linesOf(was[other]));
      const now = new Set(linesOf(is[other]));
      return gone.some((line) => now.has(line) && !before.has(line));
    });
    if (to === undefined) continue;
    const isOwn = to.startsWith("data.extra_");
    const reminds = (key: string) =>
      sections.some((s) => key === `data.${s.key}` && s.type === "tasks" && s.remind);
    const back = "Give it that heading again to undo this.";
    if (reminds(field) && !reminds(to))
      return `“${section.heading}” is not called that any more, so its dates no longer remind you. ${back}`;
    if (isOwn)
      return `“${section.heading}” is not called that any more, so it is a section of your own now. ${back}`;
  }
  return null;
}
