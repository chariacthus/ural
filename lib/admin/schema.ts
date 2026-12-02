import { z } from "zod";

/**
 * A person's name: trimmed, 1 to 60 characters, no control characters, and
 * at least one character a reader can see.
 */
export const PersonName = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^\P{Cc}*$/u)
  .regex(/[\p{L}\p{N}\p{S}\p{P}\p{Extended_Pictographic}]/u);

export const PersonChange = z
  .object({
    name: PersonName.optional(),
    active: z.boolean().optional(),
  })
  .refine((change) => change.name !== undefined || change.active !== undefined);
