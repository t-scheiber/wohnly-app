/**
 * Request schemas for chore planning: restock settings, idempotent completion,
 * swaps and the encrypted restock photo. Kept apart from request-validation.ts
 * so chore changes don't touch the shared schema file.
 */
import { z } from "zod";
import { badRequest, schemas } from "./request-validation.js";

const cipherText = z.string().min(1).max(10_000);
const id = z.string().min(1).max(128);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use yyyy-MM-dd");

const restock = {
  restockEnabled: z.boolean().optional(),
  restockName: cipherText.nullable().optional(),
  restockQuantity: z.string().max(10_000).nullable().optional(),
  restockEncrypted: z.boolean().optional(),
  restockNonce: z.string().max(256).nullable().optional(),
  restockEncryptionEpoch: z.number().int().min(1).max(2_147_483_647).optional(),
};

export const choreSchemas = {
  chore: schemas.chore.extend(restock),
  chorePatch: schemas.chore.partial().extend(restock),
  complete: z.object({
    /** Generated once per tap on the device, reused by every retry. */
    requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "Invalid request ID"),
    lastSpare: z.boolean().optional(),
  }),
  swap: z.object({
    choreId: id,
    date: day,
    fromMemberId: id,
    toMemberId: id,
    returnChoreId: id.nullable().optional(),
    returnDate: day.nullable().optional(),
  }),
  swapResponse: z.object({ accept: z.boolean() }),
  restockImage: z.object({
    // Base64 cipher of a JPEG the app shrinks to 640 px; about 150 KB in practice.
    content: z.string().min(1).max(2_000_000),
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    encrypted: z.literal(true),
    nonce: z.string().min(1).max(256),
    encryptionEpoch: z.number().int().min(1).max(2_147_483_647),
  }),
};

type RestockInput = {
  restockEnabled?: boolean;
  restockName?: string | null;
  restockQuantity?: string | null;
  restockEncrypted?: boolean;
  restockNonce?: string | null;
  restockEncryptionEpoch?: number;
};

/**
 * Prisma data for the restock columns present in the request. Encrypted names
 * need their nonce; turning restock on needs a name (sent now or stored).
 */
export function restockData(body: RestockInput, existing?: { restockName: string | null }) {
  const encrypted = body.restockEncrypted ?? false;
  if (body.restockName !== undefined && body.restockName !== null && encrypted && !body.restockNonce) {
    badRequest("Encrypted restock item requires a nonce");
  }
  const storedOrSent = body.restockName === undefined ? existing?.restockName ?? null : body.restockName;
  if (body.restockEnabled && !storedOrSent?.trim()) badRequest("Name the item to add when the last spare is used");

  const data: Record<string, unknown> = {};
  if (body.restockEnabled !== undefined) data.restockEnabled = body.restockEnabled;
  if (body.restockName !== undefined) {
    const name = body.restockName?.trim() ? body.restockName : null;
    const clear = name === null;
    data.restockName = name === null ? null : encrypted ? name : name.trim();
    data.restockQuantity = clear ? null : encrypted ? (body.restockQuantity || null) : (body.restockQuantity?.trim() || null);
    data.restockEncrypted = clear ? false : encrypted;
    data.restockNonce = clear || !encrypted ? null : body.restockNonce;
    data.restockEncryptionEpoch = body.restockEncryptionEpoch ?? 1;
    if (clear) data.restockEnabled = false;
  }
  return data;
}
