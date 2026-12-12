// A single verified purchase grants Pro. Ads need every applicable source
// to confirm free access. Undefined includes pending and unavailable checks.
export function resolveAccess(apiPro: boolean | undefined, storePro: boolean | undefined, adsAllowed: boolean) {
  return {
    isPro: apiPro === true || storePro === true,
    canShowAds: adsAllowed && apiPro === false && storePro === false,
  };
}
