// One verified grant is enough. An unanswered check is never evidence
// that the account is free, even if the other source says it is.
export function resolveAccess(
  apiPro: boolean | undefined,
  storePro: boolean | undefined,
  platform: "native" | "web" | "desktop",
) {
  const free = apiPro === false && storePro === false;
  return {
    isPro: apiPro === true || storePro === true,
    canShowAds: free && platform === "native",
    canUpgrade: free && platform !== "desktop",
  };
}
