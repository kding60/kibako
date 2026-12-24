// Which notes go on the site, and exactly what of them. Pure: files in, pages out.
import { type JsonObject, type PhotoValue, projectForCollection } from "@core/domain";
import {
  imageFinder,
  noteTypeOf,
  parseNote,
  parseTypeFile,
  publicLinks,
  splitNote,
  typeIdAt,
  type VaultSnapshot,
  type VaultType,
  withoutComments,
} from "@core/vault";
import { parse as parseYaml } from "yaml";
import { PHOTO_SIZES, type SiteCollection, type SiteFrame, type SitePage, type SiteRecord } from "./model.ts";

/** The site's own note: its title and the words on its first page. */
export const SITE_NOTE = "_site.md";
const ON_HOME = 8;

export interface Site {
  pages: { path: string; title: string; description: string; page: SitePage }[];
  /** Vault paths of the notes that went on it. */
  published: string[];
  /** Things the person should know: notes that wanted to be on the site and are not, missing photos. */
  notes: string[];
  /** Photos to copy: vault path by id. */
  photos: Map<string, string>;
}

const fileTitle = (path: string) => (path.split("/").at(-1) ?? path).replace(/\.md$/, "");

/** An address made of the title's own letters, in any script. */
export function addressOf(title: string): string {
  return (
    title
      .normalize("NFC")
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "note"
  );
}

/** A note's text with everything that is not for readers taken out, before anything else looks at it. */
export function publicText(type: VaultType, text: string, hrefOf: (target: string) => string | null): string {
  const lines = text
    .replace(/^\uFEFF/, "")
    .replaceAll("\r\n", "\n")
    .split("\n");
  const end = lines.findIndex((l, i) => i > 0 && l.trimEnd() === "---");
  const images = type.fields.filter((f) => f.type === "image").map((f) => `${f.key}:`);
  const properties = lines
    .slice(0, end + 1)
    // Links in properties are shown as words, so only their words are kept.
    .map((l) => (images.some((k) => l.startsWith(k)) ? l : publicLinks(l, () => null)));
  return [...properties, publicLinks(withoutComments(lines.slice(end + 1).join("\n")), hrefOf)].join("\n");
}

function withoutControls<T extends { header: { right?: unknown } }>(card: T): T {
  const { right: _right, ...header } = card.header;
  return { ...card, header } as T;
}

export function collectSite(
  vault: VaultSnapshot,
  options: { base: string; built: string; photoId: (path: string) => string },
): Site {
  const { base } = options;
  const notes: string[] = [];
  const types = new Map<string, VaultType>();
  for (const [path, text] of vault.notes) {
    const id = typeIdAt(path);
    if (id === null) continue;
    const { type } = parseTypeFile(id, text);
    if (type) types.set(id, type);
    else notes.push(`${path} has a problem, so none of its notes are on the site`);
  }

  // ---- Who is in, and where ----
  const chosen: { path: string; text: string; type: VaultType; href: string }[] = [];
  const taken = new Set<string>();
  const free = (wanted: string): string => {
    for (let n = 1; ; n++) {
      const href = n === 1 ? wanted : wanted.replace(/\/$/, `-${n}/`);
      if (!taken.has(href)) {
        taken.add(href);
        return href;
      }
    }
  };
  const folderOf = new Map(
    [...types.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((t) => [t, free(`${base}${addressOf(t.name)}/`)]),
  );
  for (const [path, text] of [...vault.notes].sort(([a], [b]) => a.localeCompare(b))) {
    const type = types.get(noteTypeOf(text) ?? "");
    if (!type || path.startsWith("_")) {
      if (/^publish:\s*true\s*$/m.test(text.split(/^---\s*$/m)[1] ?? ""))
        notes.push(`${path} says publish, but it has no type, so it is not on the site`);
      continue;
    }
    const note = parseNote(type, text, { fileName: fileTitle(path) });
    if (type.private || !note.publish) {
      const problem = note.problems.find((p) => p.message.startsWith("publish:"));
      if (problem) notes.push(`${path}:${problem.line} ${problem.message}`);
      continue;
    }
    chosen.push({ path, text, type, href: free(`${folderOf.get(type)}${addressOf(note.title)}/`) });
  }

  // ---- What of them ----
  const hrefOf = (target: string): string | null => {
    const wanted = target.replace(/\.md$/i, "").toLowerCase();
    const found = chosen.filter(({ path }) => {
      const p = path.replace(/\.md$/, "").toLowerCase();
      return p === wanted || p.endsWith(`/${wanted}`);
    });
    return found.length === 1 ? (found[0]?.href ?? null) : null;
  };
  const photos = new Map<string, string>();
  const find = imageFinder(vault.others);
  const photoOf =
    (from: string, shown: string | undefined) =>
    (target: string, field: string): Omit<PhotoValue, "alt"> | null => {
      // Only the cover's photo is drawn anywhere; another one would be public without being seen.
      if (`data.${field}` !== shown) {
        notes.push(`${from}: the page has no place for "${field}", so that photo is not copied`);
        return null;
      }
      if (/^https?:\/\//i.test(target)) {
        notes.push(`${from}: a photo from the web is not copied; save it in the vault to show it`);
        return null;
      }
      const found = find(target, from);
      const [path] = found;
      if (path === undefined || found.length > 1) {
        notes.push(
          path === undefined
            ? `${from}: the photo "${target}" is not in the vault`
            : `${from}: ${found.length} photos are called "${target}"; write its folder too`,
        );
        return null;
      }
      const id = options.photoId(path);
      photos.set(id, path);
      const file = (size: keyof typeof PHOTO_SIZES) => `${base}media/${id}-${size}.webp`;
      return {
        src: file("m"),
        thumb: file("s"),
        srcSet: Object.entries(PHOTO_SIZES)
          .map(([size, width]) => `${file(size as keyof typeof PHOTO_SIZES)} ${width}w`)
          .join(", "),
      };
    };
  const made = chosen.map(({ path, text, type, href }) => {
    const note = parseNote(type, publicText(type, text, hrefOf), {
      fileName: fileTitle(path),
      resolveImage: photoOf(path, type.view.collection.cards.cover?.photo_field),
    });
    const data: JsonObject = { ...note.data };
    // Switches are the person's own bookkeeping.
    for (const f of type.fields) if (f.type === "checkbox") delete data[f.key];
    const record: SiteRecord = { id: href, type: type.id, title: note.title, data };
    return { type, record, detail: note.detail };
  });

  // ---- Pages ----
  const collections = [...folderOf].flatMap(([type, href]): SiteCollection[] => {
    const cards = withoutControls(type.view.collection.cards);
    const dated = type.fields.find((f) => f.type === "date" && !f.yearly)?.key;
    const records = made
      .filter((m) => m.type === type)
      .map((m) => m.record)
      .sort(
        (a, b) =>
          (dated ? String(b.data[dated] ?? "").localeCompare(String(a.data[dated] ?? "")) : 0) ||
          a.title.localeCompare(b.title),
      )
      .map((record) => ({ ...record, data: projectForCollection(record.data, { cards }) }));
    return records.length > 0 ? [{ name: type.name, href, cards, records, total: records.length }] : [];
  });
  const site = siteNote(vault.notes.get(SITE_NOTE), hrefOf);
  const frame: SiteFrame = {
    title: site.title,
    base,
    menu: collections.map(({ name, href }) => ({ name, href })),
    built: options.built,
  };
  const pages: Site["pages"] = [
    {
      path: base,
      title: site.title,
      description: site.description,
      page: {
        ...frame,
        kind: "home",
        intro: site.intro,
        collections: collections.map((c) =>
          collections.length === 1 ? c : { ...c, records: c.records.slice(0, ON_HOME) },
        ),
      },
    },
    ...collections.map((collection) => ({
      path: collection.href,
      title: `${collection.name} · ${site.title}`,
      description: "",
      page: { ...frame, kind: "collection" as const, collection },
    })),
    ...made.map(({ type, record, detail }) => ({
      path: record.id,
      title: `${record.title} · ${site.title}`,
      description: "",
      page: {
        ...frame,
        kind: "note" as const,
        record,
        detail,
        cards: withoutControls(type.view.collection.cards),
        up: { name: type.name, href: folderOf.get(type) ?? base },
      },
    })),
  ];
  return { pages, published: chosen.map((c) => c.path), notes, photos };
}

function siteNote(text: string | undefined, hrefOf: (target: string) => string | null) {
  const { yaml, lines, bodyStart } = splitNote(text ?? "");
  let head: { title?: unknown; description?: unknown } | null = null;
  try {
    head = yaml ? parseYaml(yaml) : null;
  } catch {
    // Its defaults are shown instead; the note is the person's to fix.
  }
  const words = (value: unknown) =>
    typeof value === "string" ? publicLinks(withoutComments(value), () => null).trim() : "";
  return {
    title: words(head?.title) || "Notes",
    description: words(head?.description),
    intro: publicLinks(withoutComments(lines.slice(bodyStart).join("\n")), hrefOf).trim(),
  };
}
