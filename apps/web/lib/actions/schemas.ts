// Zod input schemas for server actions (boundary parsing; spec 00 §4.2 rule 4).
import { z } from "zod";

export { fieldRefSchema } from "@core/domain";
export const idSchema = z.string().trim().min(1).max(200);
export const packTypeSchema = z.string().regex(/^[a-z][a-z0-9_]{1,63}$/);
export const jsonObjectSchema = z.record(z.string(), z.unknown());
export const captureModeSchema = z.enum(["auto", "suggest", "explicit"]);
