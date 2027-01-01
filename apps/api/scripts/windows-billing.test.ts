import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { jwtVerify } from "jose";
import { publisherId } from "../src/lib/windows-store.js";

test("Windows licenses follow one account and expire independently of Stripe and mobile grants", {
  skip: process.env.RUN_PURCHASE_DB_TESTS !== "1",
}, async t => {
  const db = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(db.hostname));
  assert.match(db.pathname, /_test$/);
  const buyer = randomUUID(), other = randomUUID(), client = randomUUID(), itemId = randomUUID();
  const app = (await import("../src/routes/windows-store.js")).default;
  const { auth } = await import("../src/auth.js");
  const { prisma } = await import("../src/lib/prisma.js");
  const { getEntitlements } = await import("../src/lib/entitlements.js");
  const { refreshWindowsPurchases, renewWindowsKeys } = await import("../src/lib/windows-purchases.js");
  await prisma.user.createMany({ data: [buyer, other].map(id => ({
    id, name: "Test", email: id + "@example.invalid",
  })) });
  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [buyer, other] } } });
    await prisma.$disconnect();
  });
  t.mock.method(auth.api, "getSession", async ({ headers }: { headers: Headers }) => {
    const id = headers.get("x-test-session");
    return { headers: new Headers(), response: id ? { user: { id } } : null };
  });
  const call = (path: string, session: string, body: object) => app.request(path, {
    method: "POST", headers: { "x-test-session": session, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const keyFor = (id: string, days = 1) => "fixture." + Buffer.from(JSON.stringify({
    "http://schemas.microsoft.com/marketplace/2015/08/claims/key/userId": publisherId(id),
    "http://schemas.microsoft.com/marketplace/2015/08/claims/key/clientId": client.replaceAll("-", ""),
    exp: Math.floor(Date.now() / 1000) + days * 86400,
  })).toString("base64url") + ".fixture";
  const key = keyFor(buyer);
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const item = { itemId, productId: "9P3XPZCLV774", productType: "Durable", inAppOfferToken: "wohnly_pro_lifetime",
    skuType: "Full", ownershipType: "OwnedByBeneficiary", status: "Active",
    startDate: "2020-01-01T00:00:00Z", endDate: "9999-12-31T23:59:59.9999999+00:00" };
  let delay: (() => Promise<Response>) | undefined;
  let products = [item], offline = false, renewals = 0, queries = 0;
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    if (url.startsWith("https://login.microsoftonline.com/")) {
      const form = options.body as URLSearchParams;
      const resource = form.get("scope")?.replace("/.default", "");
      await jwtVerify(form.get("client_assertion")!, pair.publicKey,
        { audience: url, issuer: client, subject: client, algorithms: ["PS256"] });
      return Response.json({ access_token: resource?.endsWith("create/collections") ? "mint" : "private", resource });
    }
    const body = JSON.parse(String(options.body));
    if (url.endsWith("/keys/renew")) {
      assert.equal(body.serviceTicket, "private");
      renewals++;
      return Response.json({ key: keyFor(buyer, 30) });
    }
    assert.equal(url, "https://collections.mp.microsoft.com/v6.0/collections/query");
    assert.equal(new Headers(options.headers).get("Authorization"), "Bearer private");
    assert.equal(body.parentProductId, "9P5JTRSRMJPB");
    assert.equal(body.validityType, "Valid");
    queries++;
    if (delay) return delay();
    if (offline) return new Response(null, { status: 503 });
    return Response.json({ items: products.map(p => ({ ...p, localTicketReference: body.beneficiaries[0].localTicketReference })) });
  });
  const ticket = { userId: buyer, action: "buy" };
  delete process.env.MS_STORE_PRIVATE_KEY_BASE64;
  assert.equal((await call("/ticket", "", ticket)).status, 401);
  assert.equal((await call("/ticket", buyer, ticket)).status, 503);
  Object.assign(process.env, {
    MS_STORE_TENANT_ID: randomUUID(), MS_STORE_CLIENT_ID: client,
    MS_STORE_PRIVATE_KEY_BASE64: pair.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
    MS_STORE_CERT_SHA256: randomBytes(32).toString("base64url"),
    MS_STORE_KEY_BASE64: randomBytes(32).toString("base64"), MS_STORE_SALES_ENABLED: "false",
  });
  assert.equal((await call("/ticket", buyer, ticket)).status, 409);
  process.env.MS_STORE_SALES_ENABLED = "true";
  assert.equal((await call("/ticket", other, ticket)).status, 400);
  await prisma.user.update({ where: { id: buyer }, data: { guideWebOnly: true } });
  const created = await call("/ticket", buyer, ticket);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: buyer } })).guideWebOnly, false);
  assert.equal(created.headers.get("cache-control"), "no-store");
  assert.deepEqual(await created.json(), { publisherUserId: publisherId(buyer), serviceTicket: "mint" });
  assert.equal((await call("/verify", other, { key })).status, 503);
  assert.equal((await call("/verify", buyer, { key: keyFor(buyer, -1) })).status, 503);
  assert.equal(queries, 0);
  for (const change of [{ productId: "other" }, { status: "Revoked" }, { skuType: "Trial" },
    { ownershipType: "Shared" }, { endDate: "2021-01-01T00:00:00Z" }]) {
    products = [{ ...item, ...change }];
    assert.equal((await call("/verify", buyer, { key })).status, 409);
  }
  products = [item];
  const claim = () => call("/verify", buyer, { key });
  const results = await Promise.all([claim(), claim()]);
  assert.deepEqual(results.map(r => r.status), [200, 200]);
  assert.equal((await call("/ticket", buyer, ticket)).status, 409);
  assert.equal((await call("/verify", other, { key: keyFor(other) })).status, 409);
  assert.equal((await getEntitlements(other)).pro, false);
  assert.equal((await getEntitlements(buyer)).provider, "microsoft");
  const row = () => prisma.windowsPurchase.findUniqueOrThrow({ where: { itemId } });
  assert.ok(!(await row()).encryptedKey?.includes(key));
  const refresh = async () => {
    await prisma.windowsPurchase.update({ where: { itemId }, data: { nextCheck: new Date(0) } });
    await refreshWindowsPurchases(buyer);
  };
  await prisma.windowsPurchase.update({ where: { itemId }, data: { nextCheck: new Date(0) } });
  const unrelatedQueries = queries;
  await getEntitlements(other);
  assert.equal(queries, unrelatedQueries);
  const previous = await row();
  const priorQueries = queries;
  await renewWindowsKeys();
  assert.equal(renewals, 1);
  assert.equal(queries, priorQueries);
  assert.deepEqual((await row()).validUntil, previous.validUntil);
  const before = await row();
  offline = true;
  await refresh();
  assert.deepEqual((await row()).validUntil, before.validUntil);

  // A dormant account can outlive the 24-hour cache. A failed recheck is
  // neither a refund nor a reason to sell the same entitlement again.
  const user = (await import("../src/routes/user.js")).default;
  const webhooks = (await import("../src/routes/webhooks.js")).default;
  const headers = { "x-test-session": buyer };
  const status = () => user.request("/entitlements", { headers });
  const expired = new Date(Date.now() - 3600000);
  await prisma.windowsPurchase.update({
    where: { itemId },
    data: { verifiedAt: new Date(+expired - 86400000), validUntil: expired, nextCheck: expired },
  });
  const unavailable = await status();
  assert.equal(unavailable.status, 503);
  assert.match(unavailable.headers.get("Cache-Control") ?? "", /no-store/);
  const retry = await row();
  assert.ok(retry.encryptedKey && retry.nextCheck && retry.nextCheck > new Date());
  assert.deepEqual(retry.validUntil, expired);
  const attempts = queries;
  assert.equal((await call("/ticket", buyer, ticket)).status, 503);
  const checkout = await webhooks.request("/stripe/checkout", { method: "POST", headers });
  assert.equal(checkout.status, 503);
  assert.deepEqual(await checkout.json(), await unavailable.json());
  assert.equal((await call("/ticket", buyer, { userId: buyer, action: "restore" })).status, 200);
  assert.equal(queries, attempts);
  await prisma.userSubscription.create({ data: { userId: buyer, plan: "lifetime", provider: "stripe", status: "active" } });
  assert.equal((await getEntitlements(buyer)).provider, "stripe");
  await prisma.userSubscription.delete({ where: { userId: buyer } });
  offline = false;
  await prisma.windowsPurchase.update({ where: { itemId }, data: { nextCheck: new Date(0) } });
  assert.equal((await getEntitlements(buyer)).provider, "microsoft");
  assert.equal(queries, attempts + 1);

  const pending = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<void>();
  delay = () => { delay = undefined; started.resolve(); return pending.promise; };
  const stale = refresh();
  await started.promise;
  assert.equal((await claim()).status, 200);
  pending.resolve(Response.json({ items: [] }));
  await stale;
  assert.equal((await getEntitlements(buyer)).pro, true);
  products = [];
  await prisma.windowsPurchase.update({ where: { itemId }, data: { nextCheck: new Date(0) } });
  assert.equal((await getEntitlements(buyer)).pro, false);
  assert.equal((await row()).encryptedKey, null);
  products = [item];
  assert.equal((await call("/verify", other, { key: keyFor(other) })).status, 409);
  assert.equal((await claim()).status, 200);
  await prisma.userSubscription.create({ data: { userId: buyer, plan: "lifetime", provider: "stripe", status: "active" } });
  products = [{ ...item, status: "Revoked" }];
  await refresh();
  assert.equal((await getEntitlements(buyer)).provider, "stripe");
  await prisma.revenueCatPurchase.create({ data: { userId: buyer, transactionId: randomUUID(), store: "APP_STORE",
    eventAt: new Date(), active: true } });
  assert.equal((await getEntitlements(buyer)).provider, "revenuecat");
});
