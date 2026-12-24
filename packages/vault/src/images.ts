// Which file a note means by "[[pie.jpg]]": one answer for the checker, the servers and the public site.

const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/**
 * Finds the files a name can mean, the way Obsidian does: whole path or its end, capitals ignored.
 * One when there is no doubt (beside the note, or the full path); several when only the person can say.
 */
export function imageFinder(files: readonly string[]): (target: string, from: string) => string[] {
  const byName = new Map<string, string[]>();
  for (const path of files) {
    const name = baseName(path).toLowerCase();
    const same = byName.get(name);
    if (same) same.push(path);
    else byName.set(name, [path]);
  }
  return (target, from) => {
    const wanted = target.replace(/^\.?\//, "").toLowerCase();
    const named = (byName.get(baseName(wanted)) ?? []).filter((p) =>
      `/${p.toLowerCase()}`.endsWith(`/${wanted}`),
    );
    const beside = `${from.slice(0, from.lastIndexOf("/") + 1)}${wanted}`.toLowerCase();
    const sure =
      named.find((p) => p.toLowerCase() === beside) ?? named.find((p) => p.toLowerCase() === wanted);
    return sure ? [sure] : named;
  };
}
