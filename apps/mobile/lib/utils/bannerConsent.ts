import { googleMode } from "./googleConsent";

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
  getTCString(): Promise<string | null>;
  getPurposeConsents(): Promise<string | null>;
  getPurposeLegitimateInterests(): Promise<string | null>;
  getTCModel(): Promise<{
    vendorsDisclosed: ConsentVector;
    purposeConsents: ConsentVector;
    vendorConsents: ConsentVector;
    purposeLegitimateInterests: ConsentVector;
    vendorLegitimateInterests: ConsentVector;
    publisherRestrictions: { getRestrictionType(vendor: number, purpose: number): number | undefined };
  }>;
}

// IAB Global Vendor List, Google Advertising Products.
const GOOGLE_VENDOR = 755;

function matches(bits: string | null, vector: ConsentVector) {
  return typeof bits === "string" && /^[01]{11,24}$/.test(bits) &&
    [...bits].every((bit, index) => vector.has(index + 1) === (bit === "1"));
}

function absent(value: string | null) {
  return value === null || value === "";
}

/** An extra restriction on top of UMP. This never authorizes tracking. */
export async function permitsBanner(info: AdConsentInfo, reader: BannerConsentReader) {
  if (info.canRequestAds !== true) return false;
  try {
    const [gdpr, tc, purposes, interests] = await Promise.all([
      reader.getGdprApplies(), reader.getTCString(),
      reader.getPurposeConsents(), reader.getPurposeLegitimateInterests(),
    ]);
    // A missing IAB flag can also read as false. Require an explicit UMP result.
    if (info.status === "NOT_REQUIRED") {
      return gdpr === false && info.privacyOptionsRequirementStatus === "NOT_REQUIRED" &&
        absent(tc) && absent(purposes) && absent(interests);
    }
    // OBTAINED can mean that the user declined. Without a readable choice
    // for storage, Google and the required purposes, skip even limited ads.
    if (info.status !== "OBTAINED" || gdpr !== true ||
        info.privacyOptionsRequirementStatus !== "REQUIRED") return false;
    // The SDK decodes a separate read. Do not mix choices across revisions.
    if (typeof tc !== "string" || !/^C[\w-]{41,}(?:\.[\w-]+)+$/.test(tc)) return false;
    const model = await reader.getTCModel();
    if (tc !== await reader.getTCString() || model.vendorsDisclosed.has(GOOGLE_VENDOR) !== true ||
        !matches(purposes, model.purposeConsents) ||
        !matches(interests, model.purposeLegitimateInterests)) return false;
    return googleMode({
      vendorConsent: model.vendorConsents.has(GOOGLE_VENDOR),
      vendorInterest: model.vendorLegitimateInterests.has(GOOGLE_VENDOR),
      consent: id => model.purposeConsents.has(id),
      interest: id => model.purposeLegitimateInterests.has(id),
      restriction: id => model.publisherRestrictions.getRestrictionType(GOOGLE_VENDOR, id),
    }, false) === "nonpersonalized";
  } catch {
    return false;
  }
}
