// One account's records as notes in a vault. Only reads the database, and only adds files: a note,
// photo or type file that is already in the vault is left as it is.
import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  collectRecordRefs,
  type JsonObject,
  type MediaStore,
  mediaIdOf,
  type PackRegistry,
  type RecordEntity,
  readPhoto,
  type UnitOfWork,
} from "@core/domain";
import { noteText, parseNote, parseTypeFile, TYPES_FOLDER, type VaultType } from "@core/vault";
import { type NoteShape, shapes } from "./shapes.ts";

export interface ExportResult {
  /** Vault paths of the notes written, by type. */
  written: Record<string, string[]>;
  photos: number;
  /** Notes left out because a file of that name is already there. */
  kept: string[];
  /** What the person should look at. */
  notes: string[];
}

/** Characters a file name may not have on some system, or that would break a `[[link]]`. */
const FORBIDDEN = /[\\/:*?"<>|#^[\]]/g;
const MAX_NAME = 100;

export function fileNameOf(title: string): string {
  const name = title
    .normalize("NFC")
    .replace(/\s*:\s+/g, " - ")
    .replace(FORBIDDEN, " ")
    // biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is being removed
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const short = name.length > MAX_NAME ? name.slice(0, MAX_NAME).replace(/\s+\S*$/, "") : name;
  return short.replace(/^[._ ]+|[. ]+$/g, "") || "Untitled";
}

interface Planned {
  record: RecordEntity;
  shape: NoteShape;
  type: VaultType;
  /** Without ".md". */
  name: string;
  path: string;
}

export async function exportVault(deps: {
  uow: UnitOfWork;
  packs: PackRegistry;
  store: MediaStore;
  userId: string;
  vault: string;
  /** The folder of starter types, for those the vault does not have yet. */
  starterTypes: string;
}): Promise<ExportResult> {
  const { uow, packs, store, userId, vault } = deps;
  const result: ExportResult = { written: {}, photos: 0, kept: [], notes: [] };
  const add = (path: string, content: string | Uint8Array) => {
    mkdirSync(dirname(join(vault, path)), { recursive: true });
    writeFileSync(join(vault, path), content, { flag: "wx" });
  };

  // ---- Read everything first: a record that cannot be read must not leave half an export ----
  const { records, waiting, archived } = await uow.forTenant(userId, async (repos) => {
    const records: RecordEntity[] = [];
    let archived = 0;
    for (const packType of Object.keys(shapes)) {
      const { items, truncated } = await repos.records.listActive({ packType });
      if (truncated) throw new Error(`There are more ${packType} than one export can read`);
      records.push(...items);
      for (let cursor: string | undefined; ; ) {
        const page = await repos.records.list({ packType, status: "archived", limit: 100, cursor });
        archived += page.items.length;
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
    }
    return { records, waiting: await repos.pending.countPending(), archived };
  });

  const types = new Map<string, VaultType>();
  const typeOf = (id: string): VaultType => {
    const known = types.get(id);
    if (known) return known;
    const path = `${TYPES_FOLDER}/${id}.md`;
    const own = existsSync(join(vault, path));
    const text = readFileSync(own ? join(vault, path) : join(deps.starterTypes, `${id}.md`), "utf8");
    const { type, problems } = parseTypeFile(id, text);
    if (!type) throw new Error(`${path} has a problem: ${problems[0]?.message}`);
    if (!own) add(path, text);
    types.set(id, type);
    return type;
  };

  // ---- Names ----
  const taken = new Set<string>();
  const planned = records
    // Oldest first, so of two records with one title the first saved keeps the plain name.
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
    .flatMap((record): Planned[] => {
      const read = packs.get(record.packType)?.schema.safeParse(record.data);
      const shape = read?.success ? shapes[record.packType]?.(read.data as never) : undefined;
      if (!shape) {
        result.notes.push(
          `A ${record.packType} record (${record.id}) does not fit its pack's rules; open it in Kibako and save it, then export again`,
        );
        return [];
      }
      const type = typeOf(shape.type);
      const base = fileNameOf(shape.title);
      let name = base;
      // Unique across the export, whatever the folder, so a [[link]] by name has one meaning.
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`;
      taken.add(name.toLowerCase());
      return [{ record, shape, type, name, path: `${type.folder}/${name}.md` }];
    });
  const byId = new Map(planned.map((p) => [p.record.id, p]));

  // ---- Notes ----
  for (const { record, shape, type, name, path } of planned) {
    if (existsSync(join(vault, path))) {
      result.kept.push(path);
      continue;
    }
    const keys = new Set([...type.fields, ...type.sections].map((f) => f.key));
    const data: JsonObject = JSON.parse(JSON.stringify(shape.data));
    // A type the person has changed may no longer have a place for something.
    const also = [
      ...shape.also,
      ...Object.entries(data)
        .filter(([key, value]) => !keys.has(key) && !(Array.isArray(value) && value.length === 0))
        .map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`),
    ];

    const photo = readPhoto(record.data.photo);
    if (photo) {
      const file = await savePhoto(photo.src, name);
      if (file && keys.has("photo")) data.photo = `[[${file}]]`;
      else if (file) also.push(`![[${file}]]`);
      else result.notes.push(`${path}: its photo could not be read, so it is not in the vault`);
    }

    const related = collectRecordRefs(record.data).flatMap(({ recordId, note }) => {
      const to = byId.get(recordId);
      if (!to) {
        result.notes.push(`${path}: a link to something archived or deleted was left out`);
        return [];
      }
      const alias = to.name === to.shape.title ? "" : `|${to.shape.title.replace(/[[\]|]/g, " ")}`;
      return [`- [[${to.name}${alias}]]${note ? `: ${note.replace(/\s+/g, " ")}` : ""}`];
    });
    const text = noteText(type, data, {
      ...(name === shape.title ? {} : { title: shape.title }),
      extra: [
        ...(related.length > 0 ? [{ heading: "Related", text: related.join("\n") }] : []),
        ...(also.length > 0 ? [{ heading: "Also saved", text: also.map((l) => `- ${l}`).join("\n") }] : []),
      ],
    });
    add(path, text);
    // The vault's "recently changed" order starts out as Kibako's.
    utimesSync(join(vault, path), record.updatedAt, record.updatedAt);
    result.written[type.id] = [...(result.written[type.id] ?? []), path];
    for (const p of parseNote(type, text, { fileName: name }).problems)
      result.notes.push(`${path}:${p.line} ${p.message}`);
  }
  if (waiting > 0)
    result.notes.push(
      `${waiting} change(s) still waiting for your review in Kibako are not in the notes. Approve or reject them and export again into an empty folder to include them`,
    );
  if (archived > 0) result.notes.push(`${archived} archived record(s) were left out`);
  return result;

  async function savePhoto(src: string, name: string): Promise<string | null> {
    const id = mediaIdOf(src);
    const media = id ? await uow.forTenant(userId, (repos) => repos.media.findById(id)) : null;
    const image = media && (await store.get(media.keys.l));
    if (!image) return null;
    const file = `${name}.webp`;
    if (!existsSync(join(vault, "attachments", file))) {
      add(`attachments/${file}`, image.bytes);
      result.photos++;
    }
    return file;
  }
}
