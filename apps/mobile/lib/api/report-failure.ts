import { MutationCache } from "@tanstack/react-query";
import i18n from "@/i18n";
import { Alert } from "@/lib/utils/alert";

let lastShown = 0;

/**
 * Says so when a change could not be saved. Only for mutations marked with
 * `meta: { reportFailure: true }`: list actions where the screen itself has no
 * error handling. Deleting ten rows offline shows one message, not ten.
 */
export function createMutationCache(): MutationCache {
  return new MutationCache({
    onError: (_error, _variables, _context, mutation) => {
      if (!mutation.meta?.reportFailure || Date.now() - lastShown < 3000) return;
      lastShown = Date.now();
      Alert.alert(i18n.t("common.error"), i18n.t("common.saveFailed"));
    },
  });
}
