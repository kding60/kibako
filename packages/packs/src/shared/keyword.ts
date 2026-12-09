import { z } from "zod";

/**
 * A case-insensitive label such as a cuisine or a tag ("thai", "weeknight"). Whatever casing or
 * padding is sent ("Thai ", "THAI"), the Validation Gate stores it trimmed and lowercase, so cover
 * tints, filters and search see one stable value. Fields built from this are listed in the pack's
 * `keywordFields` (pack lint checks the two agree).
 */
export const keyword = (maxLength: number) => z.string().trim().toLowerCase().max(maxLength);
