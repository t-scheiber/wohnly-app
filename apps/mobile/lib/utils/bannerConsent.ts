// Both the demo and the store banner must use the same per-request setting.
// Non-personalized requests can still use storage and require consent.
export const bannerRequestOptions = { requestNonPersonalizedAdsOnly: true } as const;

export interface AdConsentInfo {
  status?: unknown;
  canRequestAds?: unknown;
  privacyOptionsRequirementStatus?: unknown;
}

interface ConsentVector { has(id: number): boolean }

export interface BannerConsentReader {
  getGdprApplies(): Promise<boolean>;
  getTCModel(): Promise<{
    purposeConsents: ConsentVector;
    vendorConsents: ConsentVector;
  }>;
}

// IAB Global Vendor List, Google Advertising Products.
const GOOGLE_VENDOR = 755;
const DEVICE_STORAGE = 1;

/** An extra restriction on top of UMP. This never authorizes tracking. */
export async function permitsBanner(info: AdConsentInfo, reader: BannerConsentReader) {
  if (info.canRequestAds !== true) return false;
  try {
    const gdpr = await reader.getGdprApplies();
    // A missing IAB flag can also read as false. Require an explicit UMP result.
    if (info.status === "NOT_REQUIRED") {
      return gdpr === false && info.privacyOptionsRequirementStatus === "NOT_REQUIRED";
    }
    // OBTAINED can mean that the user declined. Without a readable choice
    // for both storage and Google, skip the request, including limited ads.
    if (info.status !== "OBTAINED" || gdpr !== true ||
        info.privacyOptionsRequirementStatus !== "REQUIRED") return false;
    const model = await reader.getTCModel();
    return model.purposeConsents.has(DEVICE_STORAGE) === true &&
      model.vendorConsents.has(GOOGLE_VENDOR) === true;
  } catch {
    return false;
  }
}
