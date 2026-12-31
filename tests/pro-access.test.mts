import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import https from "node:https";
import test from "node:test";
import Stripe from "stripe";
import { resolveAccess } from "../apps/mobile/lib/payments/access";
import { confirmStripeAccess } from "../apps/mobile/lib/payments/stripe-return";
import { createAdConsentController } from "../apps/mobile/lib/utils/adConsentController";

test("web checkout, Play ownership and refunds control when a second session can show ads", {
  skip: process.env.RUN_PURCHASE_DB_TESTS !== "1",
}, async (t) => {
  const db = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(db.hostname));
  assert.match(db.pathname, /_test$/);

  const buyer = randomUUID();
  const other = randomUUID();
  const payment = "pi_" + randomUUID();
  const product = "wohnly_pro_lifetime";
  const secret = "whsec_" + randomUUID();
  const rcSecret = randomUUID();
  const price = "price_" + randomUUID();
  const appUrl = "https://app.example.invalid";
  process.env.STRIPE_SECRET_KEY = "sk_test_fixture";
  process.env.STRIPE_WEBHOOK_SECRET = secret;
  process.env.REVENUECAT_WEBHOOK_SECRET = rcSecret;
  process.env.STRIPE_PRICE_ID = price;
  process.env.APP_URL = appUrl;

  // Stub the SDK call before the route constructs its client. No hosted checkout.
  t.mock.method(https, "request", () => assert.fail("Unexpected outbound HTTPS request"));
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const checkout = t.mock.method(Object.getPrototypeOf(stripe.checkout.sessions), "create",
    async (_params: Stripe.Checkout.SessionCreateParams) => ({ url: appUrl + "/checkout" }));
  const { auth } = await import("../apps/api/src/auth.js");
  const { prisma } = await import("../apps/api/src/lib/prisma.js");
  const { default: webhooks } = await import("../apps/api/src/routes/webhooks.js");
  const { default: user } = await import("../apps/api/src/routes/user.js");
  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [buyer, other] } } });
    await prisma.$disconnect();
  });
  await prisma.user.createMany({ data: [buyer, other].map(id => ({
    id, name: "Test buyer", email: id + "@example.invalid",
  })) });

  const sessions = new Map([["web", buyer], ["phone", buyer], ["other", other]]);
  t.mock.method(auth.api, "getSession", async ({ headers }: { headers: Headers }) => {
    const id = sessions.get(headers.get("x-test-session") ?? "");
    return { headers: new Headers(), response: id ? { user: { id } } : null };
  });
  async function access(session: string) {
    const res = await user.request("/entitlements", { headers: { "x-test-session": session } });
    assert.equal(res.status, 200);
    return res.json();
  }
  const startCheckout = () => webhooks.request("/stripe/checkout", {
    method: "POST", headers: { "x-test-session": "web" },
  });
  assert.equal((await webhooks.request("/stripe/checkout", { method: "POST" })).status, 401);
  assert.equal(checkout.mock.callCount(), 0);
  const result = await startCheckout();
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { url: appUrl + "/checkout" });
  const params = checkout.mock.calls[0].arguments[0];
  assert.equal(params.mode, "payment");
  assert.deepEqual(params.line_items, [{ price, quantity: 1 }]);
  assert.equal(params.customer_email, buyer + "@example.invalid");
  assert.equal(params.client_reference_id, buyer);
  assert.deepEqual(params.metadata, { userId: buyer, product });
  assert.equal(params.success_url, appUrl + "/?purchase=success");
  assert.equal(params.cancel_url, appUrl + "/?purchase=cancelled");

  async function deliver(type: string, object: object) {
    const body = JSON.stringify({ type, data: { object }, livemode: false });
    const signature = stripe.webhooks.generateTestHeaderString({ payload: body, secret });
    const res = await webhooks.request("/stripe", {
      method: "POST", headers: { "stripe-signature": signature }, body,
    });
    assert.equal(res.status, 200);
  }
  const transaction = randomUUID();
  async function play(type: string, time: number) {
    const res = await webhooks.request("/revenuecat", {
      method: "POST",
      headers: { Authorization: "Bearer " + rcSecret, "Content-Type": "application/json" },
      body: JSON.stringify({ event: {
        type, store: "PLAY_STORE", environment: "SANDBOX", product_id: product,
        app_user_id: buyer, original_transaction_id: transaction, event_timestamp_ms: time,
      } }),
    });
    assert.equal(res.status, 200);
  }

  let permission = false;
  const gatherConsent = t.mock.fn(async () => {});
  const initializeSdk = t.mock.fn(async () => {});
  const consent = createAdConsentController({
    tracking: "android",
    gatherConsent, initializeSdk,
    // UMP can allow limited ads even after the user declines device storage.
    getConsentInfo: async () => ({ status: "OBTAINED", canRequestAds: true, privacyOptionsRequirementStatus: "REQUIRED" }),
    getGdprApplies: async () => true,
    getTCString: async () => "C" + "A".repeat(55) + ".IABC",
    getPurposeConsents: async () => permission ? "10000000000" : "00000000000",
    getPurposeLegitimateInterests: async () => "01000010110",
    getTCModel: async () => ({
      vendorsDisclosed: new Set([755]),
      purposeConsents: new Set(permission ? [1] : []),
      vendorConsents: new Set([755]),
      purposeLegitimateInterests: new Set([2, 7, 9, 10]),
      vendorLegitimateInterests: new Set([755]),
      publisherRestrictions: { getRestrictionType: () => undefined },
    }),
    showPrivacyOptionsForm: async () => {},
  });
  async function refreshPhone(storePro: boolean | undefined) {
    const api = await access("phone");
    const state = resolveAccess(api.pro, storePro, "native");
    await consent.setFreeAccount(state.canShowAds);
    return state.isPro;
  }
  const confirm = () => confirmStripeAccess(() => access("web"), new AbortController().signal, [0]);
  const session = {
    metadata: params.metadata, client_reference_id: params.client_reference_id,
    mode: params.mode, payment_intent: payment,
  };
  await deliver("checkout.session.completed", { ...session, payment_status: "unpaid" });
  assert.equal(await confirm(), false);
  await refreshPhone(undefined);
  assert.equal(gatherConsent.mock.callCount(), 0);
  assert.equal(await refreshPhone(false), false);
  assert.deepEqual(consent.getState(), { adsReady: false, localReady: true, privacyOptionsRequired: true });
  assert.equal(initializeSdk.mock.callCount(), 0);
  permission = true;
  await consent.showPrivacyOptions();
  assert.equal(consent.getState().adsReady, true);

  await deliver("checkout.session.async_payment_succeeded", { ...session, payment_status: "paid" });
  assert.equal(await confirm(), true);
  assert.equal(await refreshPhone(false), true);
  assert.equal(consent.getState().adsReady, false);
  assert.equal((await access("other")).pro, false);
  assert.equal((await startCheckout()).status, 400);
  assert.equal(checkout.mock.callCount(), 1);

  // The phone's local receipt can lag behind both providers.
  const time = Date.now();
  await play("NON_RENEWING_PURCHASE", time);
  await deliver("charge.refunded", { payment_intent: payment, refunded: true });
  assert.equal((await access("web")).provider, "revenuecat");
  assert.equal(await refreshPhone(false), true);
  assert.equal(consent.getState().adsReady, false);
  await play("CANCELLATION", time + 1);
  assert.equal((await access("web")).pro, false);
  assert.equal(await refreshPhone(true), true);
  assert.equal(consent.getState().adsReady, false);
  assert.equal(gatherConsent.mock.callCount(), 1);

  permission = false;
  assert.equal(await refreshPhone(false), false);
  assert.equal(gatherConsent.mock.callCount(), 2);
  assert.equal(consent.getState().adsReady, false);
  permission = true;
  await consent.showPrivacyOptions();
  assert.equal(consent.getState().adsReady, true);
  assert.equal(initializeSdk.mock.callCount(), 1);
});
