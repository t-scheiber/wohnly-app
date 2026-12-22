import { MutationCache } from "@tanstack/react-query";
import i18n from "@/i18n";
import { Alert } from "@/lib/utils/alert";

let lastShown = 0;

/** Checked by name, so this file doesn't load the encryption code. */
function keyMissing(error: unknown): error is Error {
  return error instanceof Error && error.name.endsWith("EncryptionKeyMissingError");
}

/**
 * Says so when a change could not be saved. Only for mutations marked with
 * `meta: { reportFailure: true }`: list actions where the screen itself has no
 * error handling. Deleting ten rows offline shows one message, not ten.
 */
export function createMutationCache(): MutationCache {
  return new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (!mutation.meta?.reportFailure || Date.now() - lastShown < 3000) return;
      lastShown = Date.now();
      Alert.alert(i18n.t("common.error"), keyMissing(error) ? error.message : i18n.t("common.saveFailed"));
    },
  });
}
