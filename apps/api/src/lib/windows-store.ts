import { createCipheriv, createDecipheriv, createHash, createPrivateKey, randomBytes, randomUUID } from "node:crypto";
import { SignJWT } from "jose";

const appId = "9P5JTRSRMJPB";
const productId = "9P3XPZCLV774";
const offer = "wohnly_pro_lifetime";
const store = "https://onestore.microsoft.com";
const collections = "https://collections.mp.microsoft.com/v6.0";
const claims = "http://schemas.microsoft.com/marketplace/2015/08/claims/key/";
const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function windowsConfig() {
  const { MS_STORE_TENANT_ID: tenant, MS_STORE_CLIENT_ID: client,
    MS_STORE_PRIVATE_KEY_BASE64: signingKey, MS_STORE_CERT_SHA256: thumbprint,
    MS_STORE_KEY_BASE64: encoded } = process.env;
  const key = Buffer.from(encoded ?? "", "base64");
  if (!tenant || !guid.test(tenant) || !client || !guid.test(client) ||
      !signingKey || !thumbprint || !/^[a-zA-Z0-9_-]{43}$/.test(thumbprint) ||
      key.length !== 32 || key.toString("base64") !== encoded) return null;
  try {
    const privateKey = createPrivateKey({ key: Buffer.from(signingKey, "base64"), type: "pkcs8", format: "der" });
    if (privateKey.asymmetricKeyType !== "rsa") return null;
    return { tenant, client, privateKey, thumbprint, key };
  } catch { return null; }
}
type Config = NonNullable<ReturnType<typeof windowsConfig>>;

export function publisherId(userId: string) {
  return createHash("sha256").update("wohnly:windows:" + userId).digest("hex");
}

async function post(url: string, body: URLSearchParams | object, token?: string) {
  const form = body instanceof URLSearchParams;
  const res = await fetch(url, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(6000),
    headers: {
      "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: form ? body : JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Microsoft Store returned HTTP " + res.status);
  const data = await res.json();
  if (!data || typeof data !== "object" || data.error) throw new Error("Invalid Store response");
  return data;
}

// Only the narrow key creation ticket is ever returned to the native client.
export async function storeToken(config: Config, purpose: "query" | "create") {
  const resource = purpose === "query" ? store : store + "/b2b/keys/create/collections";
  const endpoint = "https://login.microsoftonline.com/" + config.tenant + "/oauth2/v2.0/token";
  const assertion = await new SignJWT({})
    .setProtectedHeader({ alg: "PS256", typ: "JWT", "x5t#S256": config.thumbprint })
    .setIssuer(config.client).setSubject(config.client).setAudience(endpoint)
    .setJti(randomUUID()).setIssuedAt().setNotBefore("0s").setExpirationTime("5m")
    .sign(config.privateKey);
  const data = await post(endpoint, new URLSearchParams({
    client_id: config.client, grant_type: "client_credentials", scope: resource + "/.default",
    client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
    client_assertion: assertion,
  }));
  if (typeof data.access_token !== "string" || !data.access_token ||
      (data.resource && data.resource !== resource)) throw new Error("Invalid Store ticket");
  return data.access_token as string;
}

// These are rejection checks only. Only Microsoft's authenticated Collections
// response for this exact key can establish ownership.
export function keyExpiry(config: Config, key: string, reference: string) {
  const parts = key.split(".");
  if (parts.length !== 3 || key.length > 16384) throw new Error("Invalid Store key");
  const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  if (payload[claims + "userId"] !== reference ||
      payload[claims + "clientId"]?.replaceAll("-", "").toLowerCase() !== config.client.replaceAll("-", "").toLowerCase() ||
      !Number.isSafeInteger(payload.exp) || payload.exp * 1000 <= Date.now()) {
    throw new Error("Store key not valid for this account");
  }
  return payload.exp * 1000;
}

type License = { itemId: string; end: number };

export async function renewKey(config: Config, userId: string, key: string) {
  const reference = publisherId(userId);
  const oldExpiry = keyExpiry(config, key, reference);
  const serviceTicket = await storeToken(config, "query");
  const renewed = await post(collections + "/b2b/keys/renew", { key, serviceTicket });
  if (keyExpiry(config, renewed.key, reference) <= oldExpiry) throw new Error("Store key not extended");
  return renewed.key as string;
}

export async function checkCollection(config: Config, userId: string, key: string) {
  const reference = publisherId(userId);
  const expiry = keyExpiry(config, key, reference);
  const token = await storeToken(config, "query");
  const licenses: License[] = [];
  let continuationToken: string | undefined;
  for (let page = 0; page < 5; page++) {
    const result = await post(collections + "/collections/query", {
      beneficiaries: [{ identityType: "b2b", identityValue: key, localTicketReference: reference }],
      parentProductId: appId, productTypes: ["Durable"], validityType: "Valid", continuationToken,
    }, token);
    if (!Array.isArray(result.items)) throw new Error("Incomplete Store collection");
    for (const item of result.items) {
      if (item.localTicketReference !== reference || !item.productId) throw new Error("Unexpected Store collection");
      if (item.productId !== productId) continue;
      if ((item.inAppOfferToken && item.inAppOfferToken !== offer) || item.productType !== "Durable" ||
          !item.itemId || typeof item.itemId !== "string" || !item.status) throw new Error("Unexpected Store product");
      if (!item.ownershipType || !item.skuType) throw new Error("Missing Store license fields");
      if (item.ownershipType !== "OwnedByBeneficiary" || item.skuType !== "Full" || item.status !== "Active") continue;
      const start = Date.parse(item.startDate);
      const end = Date.parse(item.endDate);
      if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error("Invalid Store dates");
      if (start <= Date.now() && end > Date.now()) licenses.push({ itemId: item.itemId, end: Math.min(end, expiry) });
    }
    if (!result.continuationToken) return { licenses, key };
    continuationToken = result.continuationToken;
  }
  throw new Error("Store collection exceeds page limit");
}

export function sealKey(config: Config, userId: string, itemId: string, key: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", config.key, nonce);
  cipher.setAAD(Buffer.from(JSON.stringify([userId, itemId])));
  const encrypted = Buffer.concat([cipher.update(key, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString("base64");
}

export function openKey(config: Config, userId: string, itemId: string, encrypted: string) {
  const buf = Buffer.from(encrypted, "base64");
  const cipher = createDecipheriv("aes-256-gcm", config.key, buf.subarray(0, 12));
  cipher.setAAD(Buffer.from(JSON.stringify([userId, itemId])));
  cipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([cipher.update(buf.subarray(28)), cipher.final()]).toString("utf8");
}
