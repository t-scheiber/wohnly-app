/**
 * The restock item on a chore is encrypted exactly like a shopping item
 * (name and quantity in one cipher). When someone uses the last spare, the API
 * copies that cipher onto the shared list without ever seeing the name.
 */
import { decryptShoppingItem, encryptShoppingItem } from "./encrypt-service";
import { getSodium } from "./sodium";

export interface RestockFields {
  restockName: string | null;
  restockQuantity: string | null;
  restockEncrypted: boolean;
  restockNonce: string | null;
  restockEncryptionEpoch: number;
}

/** Fields to send for a restock item; null name clears it. */
export async function encryptRestock(
  name: string | null,
  quantity: string | null,
  key: Uint8Array,
  epoch: number,
): Promise<RestockFields> {
  const trimmed = name?.trim();
  if (!trimmed) {
    return { restockName: null, restockQuantity: null, restockEncrypted: false, restockNonce: null, restockEncryptionEpoch: epoch };
  }
  const enc = await encryptShoppingItem({ name: trimmed, quantity: quantity?.trim() || null }, key, epoch);
  return {
    restockName: enc.name,
    restockQuantity: null,
    restockEncrypted: true,
    restockNonce: enc.nonce,
    restockEncryptionEpoch: epoch,
  };
}

/** Replace the stored cipher with the readable item name and quantity. */
type StoredRestock = {
  restockName?: string | null;
  restockQuantity?: string | null;
  restockEncrypted?: boolean | null;
  restockNonce?: string | null;
};

export async function decryptRestock<T extends StoredRestock>(chore: T, key: Uint8Array): Promise<T> {
  if (!chore.restockEncrypted || !chore.restockNonce || !chore.restockName) return chore;
  const item = await decryptShoppingItem(
    { name: chore.restockName, quantity: chore.restockQuantity ?? null, encrypted: true, nonce: chore.restockNonce },
    key,
  );
  return { ...chore, restockName: item.name, restockQuantity: item.quantity ?? null };
}

/** Random ID for one user action; retries of that action reuse it. */
export async function newRequestId(): Promise<string> {
  const s = await getSodium();
  return s.to_hex(s.randombytes_buf(16));
}
