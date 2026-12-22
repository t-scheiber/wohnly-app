import { MutationCache } from "@tanstack/react-query";
import i18n from "@/i18n";
import { isKeyMissing } from "@/lib/crypto/not-linked-message";
import { Alert } from "@/lib/utils/alert";

let lastShown = 0;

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
      Alert.alert(i18n.t("common.error"), isKeyMissing(error) ? error.message : i18n.t("common.saveFailed"));
    },
  });
}
