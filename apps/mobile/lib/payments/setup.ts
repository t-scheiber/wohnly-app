import Purchases, {
  LOG_LEVEL,
  PRODUCT_CATEGORY,
  type CustomerInfo,
  type PurchasesError,
  type PurchasesOffering,
  type PurchasesOfferings,
  type PurchasesPackage,
  type PurchasesStoreProduct,
} from "react-native-purchases";
import { isLifetimeProduct, LIFETIME_SKU } from "./lifetime";
import { Platform } from "react-native";
import { isPurchaseCancelled, StoreUnavailableError, withStoreTimeout, type PurchaseOutcome } from "./store-request";

/** Must match RevenueCat entitlement identifier in the dashboard. */
export const REVENUECAT_ENTITLEMENT_ID = "Wohnly Pro";

/** RevenueCat public SDK keys (safe to ship in the client; override via EXPO_PUBLIC_*). */
const REVENUECAT_PUBLIC_API_KEYS = {
  ios: "appl_RAWeWdPXRbUnvPgaegDJzmpHCwO",
  android: "goog_drczxITwJXQiqAzjihMOBakvibf",
} as const;

/** Show paywall UI without a live store product (dev / App Store screenshot). */
export function isPaywallPreviewEnabled(): boolean {
  return (
    __DEV__ || process.env.EXPO_PUBLIC_PAYWALL_PREVIEW === "true"
  );
}

export function getRevenueCatPublicApiKey(): string | undefined {
  if (Platform.OS === "web") return undefined;
  const raw = Platform.select({
    ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? REVENUECAT_PUBLIC_API_KEYS.ios,
    android:
      process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? REVENUECAT_PUBLIC_API_KEYS.android,
    default:
      process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? REVENUECAT_PUBLIC_API_KEYS.android,
  });
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : undefined;
}

function getConfiguredOfferingIdentifier(): string | undefined {
  const raw = process.env.EXPO_PUBLIC_REVENUECAT_OFFERING_ID;
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : undefined;
}

/**
 * RevenueCat / store misconfiguration (e.g. App Store product not linked to an offering).
 * Used to show a helpful message instead of a raw SDK string.
 */
export function isRevenueCatStoreSetupError(error: PurchasesError | Error | unknown): boolean {
  const msg = String(
    error && typeof error === "object" && "message" in error ? (error as { message?: string }).message : error,
  ).toLowerCase();
  const code =
    error && typeof error === "object" && "readableErrorCode" in error
      ? String((error as PurchasesError).readableErrorCode ?? "")
      : "";
  if (code === "CONFIGURATION_ERROR" || code.includes("CONFIGURATION")) return true;
  return (
    msg.includes("app store product") ||
    msg.includes("no app store product") ||
    msg.includes("google play product") ||
    (msg.includes("store product") && msg.includes("registered")) ||
    msg.includes("revcat sdk troubleshooting") ||
    msg.includes("configuration error") ||
    msg.includes("why-are-offerings-empty") ||
    msg.includes("offerings empty")
  );
}

function pickPurchasablePackage(
  offering: PurchasesOffering | null,
): PurchasesPackage | undefined {
  if (!offering) return undefined;
  return [offering.lifetime, ...offering.availablePackages].find(
    (pkg): pkg is PurchasesPackage => !!pkg && isLifetimeProduct(pkg.product),
  );
}

function getOfferingByIdentifier(
  offerings: PurchasesOfferings,
  identifier: string | undefined,
): PurchasesOffering | null {
  if (!identifier) return null;
  return offerings.all[identifier] ?? null;
}

function findOfferingWithPurchasablePackage(
  offerings: PurchasesOfferings,
): PurchasesOffering | null {
  const preferredId = getConfiguredOfferingIdentifier();
  const ordered: PurchasesOffering[] = [];

  const preferred = getOfferingByIdentifier(offerings, preferredId);
  if (preferred) ordered.push(preferred);
  if (offerings.current) ordered.push(offerings.current);

  for (const offering of Object.values(offerings.all)) {
    if (!ordered.includes(offering)) ordered.push(offering);
  }

  for (const offering of ordered) {
    if (pickPurchasablePackage(offering)) return offering;
  }

  return null;
}

export type PaywallPurchaseTarget =
  | { kind: "package"; pkg: PurchasesPackage; offering: PurchasesOffering }
  | { kind: "product"; product: PurchasesStoreProduct };

/**
 * Resolves a package (preferred) or store product for the current platform.
 */
export async function resolvePaywallPurchaseTarget(userId: string): Promise<PaywallPurchaseTarget | null> {
  await verifyStoreUser(userId);
  const configuredSku = Platform.OS === "ios"
    ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_PRODUCT_ID
    : process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_PRODUCT_ID;
  if (configuredSku != null && configuredSku.trim() !== LIFETIME_SKU) return null;
  const offerings = await withStoreTimeout(Purchases.getOfferings());
  const offering = findOfferingWithPurchasablePackage(offerings);
  const pkg = pickPurchasablePackage(offering);
  if (offering && pkg) return { kind: "package", pkg, offering };

  const products = await withStoreTimeout(
    Purchases.getProducts([LIFETIME_SKU], PRODUCT_CATEGORY.NON_SUBSCRIPTION),
  );
  const product = products.find(isLifetimeProduct);
  return product ? { kind: "product", product } : null;
}

// Serialize SDK account changes, including development remounts.
let pending: { userId: string; ready: Promise<void> } | undefined;

export function initRevenueCat(userId: string): Promise<void> {
  if (pending?.userId === userId) return pending.ready;
  const ready = (pending?.ready ?? Promise.resolve())
    .catch(() => {})
    .then(() => configureRevenueCat(userId));
  pending = { userId, ready };
  void ready.catch(() => {
    if (pending?.ready === ready) pending = undefined;
  });
  return ready;
}

async function configureRevenueCat(userId: string) {
  if (Platform.OS === "web") return;

  Purchases.setLogLevel(__DEV__ ? LOG_LEVEL.DEBUG : LOG_LEVEL.ERROR);

  const apiKey = getRevenueCatPublicApiKey();
  if (!apiKey) throw new StoreUnavailableError("Purchases are unavailable.");

  if (await Purchases.isConfigured()) {
    if (await Purchases.getAppUserID() !== userId) await Purchases.logIn(userId);
  } else {
    Purchases.configure({ apiKey, appUserID: userId });
  }
}

/**
 * Check if the current user has the "Wohnly Pro" entitlement.
 */
export async function checkPro(): Promise<boolean> {
  if (Platform.OS === "web") return false;

  try {
    const customerInfo = await Purchases.getCustomerInfo();
    return customerInfo.entitlements.active[REVENUECAT_ENTITLEMENT_ID] !== undefined;
  } catch (err) {
    console.error("Failed to check Pro status:", err);
    return false;
  }
}

// A user action must never switch the SDK back to a previous account.
async function verifyStoreUser(userId: string) {
  const identity = pending;
  if (Platform.OS === "web" || !userId || identity?.userId !== userId) {
    throw new StoreUnavailableError("Store account unavailable.");
  }
  await withStoreTimeout(identity.ready);
  const storeUser = await withStoreTimeout(Purchases.getAppUserID());
  if (identity !== pending || storeUser !== userId) {
    throw new StoreUnavailableError("Store account changed.");
  }
  return identity;
}

async function executePurchase(target: PaywallPurchaseTarget) {
  if (target.kind === "package") {
    return Purchases.purchasePackage(target.pkg);
  }
  return Purchases.purchaseStoreProduct(target.product);
}

/** Purchase the lifetime "Wohnly Pro" package. */
export async function purchaseLifetime(
  userId: string,
  target: PaywallPurchaseTarget,
  onResult: (info: CustomerInfo) => void,
): Promise<PurchaseOutcome> {
  try {
    const identity = await verifyStoreUser(userId);
    if (!isLifetimeProduct(target.kind === "package" ? target.pkg.product : target.product)) {
      throw new StoreUnavailableError("No lifetime package or product found in offerings. Please check your RevenueCat dashboard configuration.");
    }

    const { customerInfo } = await executePurchase(target);
    if (identity !== pending) throw new StoreUnavailableError("Store account changed.");
    onResult(customerInfo);
    return customerInfo.entitlements.active[REVENUECAT_ENTITLEMENT_ID] !== undefined
      ? "purchased"
      : "not_active";
  } catch (err: unknown) {
    if (isPurchaseCancelled(err)) return "cancelled";
    console.error("Purchase failed:", err);
    throw err;
  }
}

/**
 * Restore previous purchases (e.g., after reinstall or new device).
 */
export async function restorePurchases(
  userId: string,
  onResult: (info: CustomerInfo) => void,
): Promise<boolean> {
  try {
    const identity = await verifyStoreUser(userId);
    const customerInfo = await Purchases.restorePurchases();
    if (identity !== pending) throw new StoreUnavailableError("Store account changed.");
    onResult(customerInfo);
    return customerInfo.entitlements.active[REVENUECAT_ENTITLEMENT_ID] !== undefined;
  } catch (err) {
    console.error("Restore failed:", err);
    throw err;
  }
}

/**
 * Get the current customer info for display.
 */
export async function getCustomerInfo() {
  if (Platform.OS === "web") return null;

  try {
    return await Purchases.getCustomerInfo();
  } catch (err) {
    console.error("Failed to get customer info:", err);
    return null;
  }
}

/**
 * Get available offerings for paywall display.
 */
export async function getOfferings() {
  if (Platform.OS === "web") return null;

  try {
    return await Purchases.getOfferings();
  } catch (err) {
    console.error("Failed to get offerings:", err);
    return null;
  }
}
