import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { betterAuth } from "better-auth";

test("only new web OAuth accounts have verified history, and native sign-in ends it", {
  skip: process.env.RUN_PURCHASE_DB_TESTS !== "1",
}, async t => {
  const dbUrl = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(dbUrl.hostname));
  assert.match(dbUrl.pathname, /_test$/);
  const { auth } = await import("../src/auth.js");
  const { prisma } = await import("../src/lib/prisma.js");
  const { watchGuides } = await import("../src/lib/guide-access.js");
  const baseURL = "https://api.test.invalid";
  const fixture = betterAuth({
    ...auth.options, baseURL, secret: randomUUID(),
    socialProviders: { google: { clientId: "test", clientSecret: "test" } },
  });
  const provider = (await fixture.$context).socialProviders.find(p => p.id === "google")!;
  let id = randomUUID();
  const emails = [id + "@example.test"];
  t.after(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await prisma.$disconnect();
  });
  t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected network"); });
  t.mock.method(provider, "validateAuthorizationCode", async () => ({ accessToken: "fixture" }));
  t.mock.method(provider, "getUserInfo", async () => ({
    user: { id, email: id + "@example.test", emailVerified: true, name: "Guide test" }, data: { sub: id },
  }));
  let cookie = "";
  async function login(web: boolean) {
    const callbackURL = web ? "https://wohnly.app" : "wohnly://auth/callback";
    const res = await fixture.handler(new Request(baseURL + "/api/auth/sign-in/social", {
      method: "POST",
      headers: { cookie, "content-type": "application/json", origin: "https://wohnly.app", "sec-fetch-site": "same-site" },
      body: JSON.stringify({ provider: "google", callbackURL, disableRedirect: true,
        additionalData: { serverContext: { webSignup: true } } }),
    }));
    assert.equal(res.status, 200);
    const state = new URL((await res.json()).url).searchParams.get("state");
    const headers = { cookie: res.headers.getSetCookie().map(c => c.split(";")[0]).join("; ") };
    const result = await fixture.handler(new Request(baseURL + "/api/auth/callback/google?code=fixture&state=" + state, { headers }));
    assert.equal(result.status, 302);
    assert.ok(result.headers.getSetCookie().some(c => c.includes("session_token=")));
    cookie = result.headers.getSetCookie().find(c => c.includes("session_token="))!.split(";")[0];
    const session = await fixture.api.getSession({ headers: new Headers({ cookie }) });
    assert.ok(session?.user && !("guideWebOnly" in session.user));
    return prisma.user.findUniqueOrThrow({ where: { email: id + "@example.test" } });
  }
  const web = await login(true);
  assert.equal(web.guideWebOnly, true);
  let switching = false;
  const stopSwitch = watchGuides(web.id, () => { switching = true; });
  id = randomUUID();
  emails.push(id + "@example.test");
  assert.notEqual((await login(true)).id, web.id);
  assert.ok(switching);
  stopSwitch();
  id = emails[0].split("@")[0] as typeof id;
  assert.equal((await login(true)).id, web.id);
  let signedOut = false;
  const stop = watchGuides(web.id, () => { signedOut = true; });
  const logout = await fixture.handler(new Request(baseURL + "/api/auth/sign-out", {
    method: "POST", headers: { cookie, origin: "https://wohnly.app" },
  }));
  assert.equal(logout.status, 200);
  assert.ok(signedOut);
  stop();
  assert.equal((await login(true)).guideWebOnly, true);
  let closed = false;
  const unsubscribe = watchGuides(web.id, () => { closed = true; });
  assert.equal((await login(false)).guideWebOnly, false);
  assert.ok(closed);
  unsubscribe();
  assert.equal((await login(true)).guideWebOnly, false);
  id = randomUUID();
  emails.push(id + "@example.test");
  assert.equal((await login(false)).guideWebOnly, false);
});
