/** Request body schemas for the HTTP API. CardSpecSchema is shared with the generator. */
import { z } from "zod";
import { CardSpecSchema, GenerateRequestSchema } from "../generator/schema";

export { CardSpecSchema, GenerateRequestSchema };
export { SignupSchema, LoginSchema } from "./auth";
export { SettingsPatchSchema } from "./settings";

const cardName = z.string().trim().min(1).max(80);

export const CreateCardSchema = z.object({
  name: cardName,
  spec: CardSpecSchema,
  remixOf: z.string().max(64).optional(),
});

export const UpdateCardSchema = z
  .object({
    name: cardName.optional(),
    spec: CardSpecSchema.optional(),
    primary: z.literal(true).optional(),
  })
  .refine((v) => v.name !== undefined || v.spec !== undefined || v.primary !== undefined, "nothing to update");

const note = z.string().trim().max(500);

export const AddHolderSchema = z
  .object({
    slug: z.string().trim().max(64).optional(),
    cardId: z.string().trim().max(64).optional(),
    note: note.optional(),
  })
  .refine((v) => !!v.slug || !!v.cardId, "slug or cardId is required");

export const UpdateHolderSchema = z.object({ note });

export const PublishSchema = z.object({
  cardId: z.string().max(64),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional(),
  tags: z.array(z.string().trim().max(40)).max(12).optional(),
});
