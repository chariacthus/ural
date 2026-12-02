import { z } from "zod";

/** A person's name: trimmed, 1 to 60 characters. */
export const PersonName = z.string().trim().min(1).max(60);

export const PersonChange = z
  .object({
    name: PersonName.optional(),
    active: z.boolean().optional(),
  })
  .refine((change) => change.name !== undefined || change.active !== undefined);
