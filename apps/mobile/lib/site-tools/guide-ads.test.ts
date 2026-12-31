import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { googleMode } from "../utils/googleConsent";

const read = (file: string) => readFileSync(new URL("../../" + file, import.meta.url), "utf8");
const sources = read("site/guide-access.js") + "\n" + read("site/guide-ads.js");
const bootstrap = "startGuideAds(subscribeGuideAccess, googleMode);";
const pages = process.env.VERIFY_GUIDE_EXPORT === "1" ? [
  "how-to-split-rent", "how-to-settle-shared-expenses", "chore-rota-that-lasts", "moving-in-together-checklist",
] : ["source"];
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const grant = {
  cmpStatus: "loaded", eventStatus: "tcloaded", gdprApplies: true,
  tcString: "C" + "A".repeat(55) + ".IABC",
  vendor: { disclosedVendors: { 755: true }, consents: { 755: true }, legitimateInterests: { 755: true } },
  purpose: { consents: { 1: true }, legitimateInterests: { 2: true, 7: true, 9: true, 10: true } },
  publisher: { restrictions: {} },
};

const streamId = "a".repeat(36);
function guide(script: string, googleEnabled = "true") {
  let now = 0;
  let focused = true;
  let serial = 0;
  const timers = new Map<number, { ms: number; run: () => void }>();
  const feeds: { close(): void; onmessage(event: { data: string; lastEventId?: string }): void; onerror(): void }[] = [];
  let automatic = true;
  const requests: { signal: AbortSignal; resolve: (value: Response) => void; reject: () => void }[] = [];
  function reply(body: unknown, status = 200, cache = "private, no-store", index = requests.length - 1) {
    requests[index].resolve(new Response(JSON.stringify(body), {
      status, headers: { "content-type": "application/json", "cache-control": cache },
    }));
    return flush();
  }
  let choice!: (data: unknown, success: boolean) => void;
  let observe!: () => void;
  const events: Record<string, () => void> = {};
  const banners = { pushes: 0, requestNonPersonalizedAds: -1, push() { this.pushes++; } };
  const loader: { onload(): void; onerror(): void }[] = [];
  const local = { hidden: true };
  const slot = { dataset: { adStatus: "" }, remove() { box.visibleSlot = false; } };
  const template = { content: { firstElementChild: { cloneNode: () => slot } }, dataset: { src: "mock", googleEnabled } };
  const box = {
    hidden: true, visibleSlot: false,
    querySelector: (tag: string) => tag === "a" ? local : template,
    append() { this.visibleSlot = true; },
  };
  const navigator = { onLine: true };
  const window = {
    adsbygoogle: banners,
    addEventListener(name: string, callback: () => void) { events[name] = callback; },
    googlefc: { callbackQueue: { push: (hooks: { CONSENT_API_READY(): void }) => hooks.CONSENT_API_READY() } },
    __tcfapi(command: string, version: number, callback: typeof choice) {
      assert.equal(command, "addEventListener");
      assert.equal(version, 2);
      choice = callback;
    },
  };
  const document = {
    hasFocus: () => focused, visibilityState: "visible", addEventListener: window.addEventListener,
    querySelector: () => box, createElement: () => ({ remove() {} }),
    head: { append: (tag: typeof loader[number]) => loader.push(tag) },
  };
  runInNewContext(script.replace(/^export /gm, ""), {
    window, navigator, document, googleMode, AbortController, performance: { now: () => now },
    EventSource: class {
      onmessage!: (event: { data: string; lastEventId?: string }) => void;
      onerror!: () => void;
      constructor(url: string, options: EventSourceInit) {
        assert.equal(url, "https://api.wohnly.app/api/guide-access");
        assert.equal(options.withCredentials, true);
        feeds.push(this);
        Object.defineProperty(this, "onmessage", {
          set(fn) {
            Object.defineProperty(this, "onmessage", { value: fn });
            if (automatic) fn({ data: "true", lastEventId: streamId });
          }, configurable: true,
        });
      }
      close() {}
    },
    fetch(url: string, opts: RequestInit) {
      assert.equal(url, "https://api.wohnly.app/api/guide-access");
      assert.equal(new Headers(opts.headers).get("x-guide-stream"), streamId);
      assert.equal(opts.credentials, "include");
      assert.equal(opts.cache, "no-store");
      assert.equal(opts.redirect, "error");
      assert.equal(opts.referrerPolicy, "no-referrer");
      return new Promise<Response>((resolve, reject) => requests.push({ signal: opts.signal!, resolve, reject }));
    },
    MutationObserver: class {
      constructor(fn: () => void) { observe = fn; }
      observe() {}
      disconnect() {}
    },
    setTimeout(run: () => void, ms: number) { timers.set(++serial, { run, ms }); return serial; },
    clearTimeout(id: number) { timers.delete(id); },
  });
  return { feeds, manual() { automatic = false; }, choice, local, box, loader, banners, events, navigator, document, requests, reply,
    tick(ms: number) {
      now += ms;
      const timer = [...timers.entries()].find(([, v]) => v.ms === ms);
      assert.ok(timer);
      timers.delete(timer[0]);
      timer[1].run();
    },
    delay(ms: number) { now += ms; },
    blur() { focused = false; events.blur(); },
    focus() { focused = true; events.focus(); },
    hidden() { assert.ok(box.hidden && local.hidden && !box.visibleSlot); },
    noFill() { slot.dataset.adStatus = "unfilled"; observe(); } };
}

for (const page of pages) {
  const script = page === "source" ? sources + "\n" + bootstrap :
    read("dist/" + page + ".html").match(/<script type="module">([\s\S]+?)<\/script>/)?.[1];
  assert.ok(script?.includes(bootstrap) && script.includes(sources), page);
  const open = () => guide(script!);
  const free = { eligible: true };

  test(page + " keeps Google off until the site is ready and requires a stream handle", async () => {
    const g = guide(script!, "false");
    g.choice(grant, true);
    await g.reply(free);
    assert.equal(g.loader.length, 0);
    assert.ok(!g.box.hidden && !g.local.hidden);
    const h = open();
    h.manual();
    h.choice(grant, true);
    h.feeds[0].onmessage({ data: "true" });
    h.hidden();
    assert.equal(h.requests.length, 0);
  });

  test(page + " keeps the frame when focus stays in the document", async () => {
    const g = open();
    g.choice(grant, true);
    await g.reply(free);
    g.loader[0].onload();
    await g.reply(free);
    g.events.blur();
    g.tick(0);
    assert.ok(g.box.visibleSlot);
    g.blur();
    g.tick(0);
    g.hidden();
  });

  test(page + " requires a live stream and drops pending replies on a remote purchase", async () => {
    const g = open();
    g.manual();
    g.choice(grant, true);
    assert.equal(g.requests.length, 0);
    g.feeds[0].onmessage({ data: "true", lastEventId: streamId });
    await g.reply(free);
    g.loader[0].onload();
    g.feeds[0].onmessage({ data: "false" });
    g.hidden();
    assert.ok(g.requests[1].signal.aborted);
    await g.reply(free);
    assert.equal(g.banners.pushes, 0);
    const h = open();
    h.choice(grant, true);
    await h.reply(free);
    h.loader[0].onload();
    await h.reply(free);
    assert.ok(h.box.visibleSlot);
    h.feeds[0].onerror();
    h.hidden();
  });

  test(page + " requires a current, affirmative, uncached decision", async () => {
    for (const [body, status, cache] of [
      [{ eligible: false }], [null], [{}], [{ eligible: "true" }], [{ ...free, id: "ignored" }],
      [free, 401], [free, 503], [free, 200, "public"],
    ] as const) {
      const g = open();
      assert.equal(g.requests.length, 0);
      g.choice(grant, true);
      g.hidden();
      await g.reply(body, status, cache);
      g.hidden();
      assert.equal(g.loader.length, 0);
    }
    const g = open();
    g.choice(grant, true);
    g.requests[0].reject();
    await flush();
    g.hidden();
    const late = open();
    late.choice(grant, true);
    late.tick(3000);
    assert.ok(late.requests[0].signal.aborted);
    await late.reply(free);
    late.hidden();
  });

  test(page + " refuses Google on denial, malformed consent, loss of eligibility or offline", async () => {
    for (const data of [
      { ...grant, vendor: { ...grant.vendor, consents: { 755: false } } },
      { ...grant, purpose: { ...grant.purpose, consents: { 1: false } } },
      { ...grant, tcString: "" }, { ...grant, vendor: {} },
    ]) {
      const g = open();
      g.choice(data, true);
      g.hidden();
      await g.reply(free);
      assert.ok(!g.box.hidden && !g.local.hidden);
      assert.equal(g.loader.length, 0);
      g.tick(5000);
      await g.reply({ eligible: false });
      g.hidden();
    }
    const g = open();
    g.navigator.onLine = false;
    g.choice(grant, true);
    assert.equal(g.requests.length, 0);
    g.navigator.onLine = true;
    g.events.online();
    await g.reply(free);
    g.navigator.onLine = false;
    g.events.offline();
    g.loader[0].onload();
    g.hidden();
    assert.equal(g.banners.pushes, 0);
  });

  test(page + " checks again before a push, shows one fallback and never personalizes", async () => {
    const g = open();
    g.choice({ ...grant, purpose: { ...grant.purpose, consents: { 1: true, 3: true, 4: true } } }, true);
    await g.reply(free);
    assert.equal(g.banners.requestNonPersonalizedAds, 1);
    g.loader[0].onload();
    assert.equal(g.banners.pushes, 0);
    await g.reply(free);
    assert.ok(g.box.visibleSlot && g.local.hidden);
    g.noFill();
    await g.reply(free);
    assert.ok(!g.box.visibleSlot && !g.local.hidden);
    g.choice(grant, true);
    assert.equal(g.banners.pushes, 1);
    g.tick(10000);
    g.hidden();
  });

  test(page + " drops stale responses on session changes, navigation and withdrawal", async () => {
    const g = open();
    g.choice(grant, true);
    g.blur();
    g.tick(0);
    g.focus();
    await g.reply({ eligible: false });
    await g.reply(free, 200, "no-store", 0);
    g.hidden();
    assert.equal(g.loader.length, 0);
    for (const event of ["storage", "pagehide", "visibilitychange", "withdraw"]) {
      const h = open();
      h.choice(grant, true);
      await h.reply(free);
      h.loader[0].onload();
      if (event === "visibilitychange") h.document.visibilityState = "hidden";
      if (event === "withdraw") h.choice({ ...grant, eventStatus: "cmpuishown" }, true);
      else h.events[event]();
      assert.ok(h.requests[1].signal.aborted);
      await h.reply(free);
      h.hidden();
      assert.equal(h.banners.pushes, 0);
    }
  });

  test(page + " purchases block a late creative, an active slot and pending no-fill", async () => {
    for (const when of ["loading", "visible", "fallback"]) {
      const g = open();
      g.choice(grant, true);
      await g.reply(free);
      g.loader[0].onload();
      if (when !== "loading") {
        await g.reply(free);
        if (when === "visible") g.tick(5000);
        else g.noFill();
      }
      await g.reply({ eligible: false });
      g.hidden();
      assert.equal(g.banners.pushes, when === "loading" ? 0 : 1);
    }
    const h = open();
    h.choice(grant, true);
    await h.reply(free);
    h.delay(11000);
    h.loader[0].onload();
    await flush();
    h.hidden();
    assert.equal(h.banners.pushes, 0);
  });

  test(page + " invalidates withdrawn consent, verifies regrant and avoids reload pushes", async () => {
    const g = open();
    g.choice(grant, true);
    await g.reply(free);
    g.choice({ ...grant, purpose: {} }, true);
    g.loader[0].onload();
    await g.reply(free);
    assert.ok(!g.local.hidden);
    assert.equal(g.banners.pushes, 0);
    g.choice(grant, true);
    await g.reply(free);
    g.loader[1].onload();
    await g.reply(free);
    assert.equal(g.banners.pushes, 1);
    g.events.pagehide();
    g.hidden();
    g.events.pageshow();
    await g.reply(free);
    assert.equal(g.loader.length, 2);
    assert.equal(g.banners.pushes, 1);
  });
}
