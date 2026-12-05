import { customAlphabet, nanoid } from "nanoid";

/** Public share slug: 10 chars, url-safe lowercase. */
export const newSlug = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 10);
/** Opaque record id. */
export const newId = () => nanoid(16);
