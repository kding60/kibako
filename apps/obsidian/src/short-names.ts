// Obsidian's editor knows "python" after the ``` of a block but not "py", though its pages colour both.

interface Mode {
  name: string;
  /** The ends of the names of its files. */
  ext?: string[];
  alias?: string[];
}

/** Lets a language go by the ends of its files' names too, where no other has that name. Gives back a way to undo it. */
export function addShortNames(modes: Mode[]): () => void {
  const taken = new Set(
    modes.flatMap(({ name, alias = [] }) => [name, ...alias]).map((n) => n.toLowerCase()),
  );
  const before = new Map<Mode, string[] | undefined>();
  for (const mode of modes) {
    const more = (mode.ext ?? []).filter((end) => !taken.has(end.toLowerCase()));
    if (more.length === 0) continue;
    for (const end of more) taken.add(end.toLowerCase());
    before.set(mode, mode.alias);
    mode.alias = [...(mode.alias ?? []), ...more];
  }
  return () => {
    for (const [mode, alias] of before) {
      if (alias) mode.alias = alias;
      else delete mode.alias;
    }
  };
}
