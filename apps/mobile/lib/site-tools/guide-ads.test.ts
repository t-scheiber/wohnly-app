import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { googleMode } from "../utils/googleConsent";

const script = readFileSync(new URL("../../site/guide-ads.js", import.meta.url), "utf8");
const grant = {
  cmpStatus: "loaded", eventStatus: "tcloaded", gdprApplies: true,
  tcString: "C" + "A".repeat(55) + ".IABC",
  vendor: { disclosedVendors: { 755: true }, consents: { 755: true }, legitimateInterests: { 755: true } },
  purpose: { consents: { 1: true }, legitimateInterests: { 2: true, 7: true, 9: true, 10: true } },
  publisher: { restrictions: {} },
};

function guide() {
  let access!: (free: boolean | undefined) => void;
  let choice!: (data: unknown, success: boolean) => void;
  let observe!: () => void;
  const events: Record<string, () => void> = {};
  const banners = { pushes: 0, requestNonPersonalizedAds: -1, push() { this.pushes++; } };
  const loader: { onload(): void; onerror(): void }[] = [];
  const local = { hidden: true };
  const slot = { dataset: { adStatus: "" }, remove() { box.visibleSlot = false; } };
  const template = { content: { firstElementChild: { cloneNode: () => slot } }, dataset: { src: "mock" } };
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
  runInNewContext(script.replace(/^export /m, "") + "\nstartGuideAds(subscribe, googleMode)", {
    window, navigator, googleMode,
    subscribe: (callback: typeof access) => { access = callback; },
    document: { querySelector: () => box, createElement: () => ({ remove() {} }), head: { append: (tag: typeof loader[number]) => loader.push(tag) } },
    MutationObserver: class {
      constructor(fn: () => void) { observe = fn; }
      observe() {}
      disconnect() {}
    },
    setTimeout() {}, clearTimeout() {},
  });
  return { access, choice, local, box, loader, banners, events, navigator,
    noFill() { slot.dataset.adStatus = "unfilled"; observe(); } };
}

test("a guide never assumes anonymous or paid traffic is eligible", () => {
  const g = guide();
  g.choice(grant, true);
  for (const state of [undefined, false]) {
    g.access(state);
    assert.ok(g.box.hidden && g.local.hidden);
    assert.equal(g.loader.length, 0);
  }
});

test("refusal, vendor denial, malformed consent and offline never load an ad script", () => {
  const g = guide();
  g.access(true);
  assert.ok(g.box.hidden);
  for (const data of [
    { ...grant, vendor: { ...grant.vendor, consents: { 755: false } } },
    { ...grant, purpose: { ...grant.purpose, consents: { 1: false } } },
    { ...grant, tcString: "" }, { ...grant, vendor: {} },
  ]) {
    g.choice(data, true);
    assert.ok(!g.box.hidden && !g.local.hidden);
  }
  g.navigator.onLine = false;
  g.choice(grant, true);
  assert.equal(g.loader.length, 0);
  g.navigator.onLine = true;
  g.events.online();
  assert.equal(g.loader.length, 1);
  g.navigator.onLine = false;
  g.events.offline();
  g.loader[0].onload();
  assert.equal(g.banners.pushes, 0);
  assert.ok(!g.box.hidden && !g.local.hidden);
  g.events.pagehide();
  assert.ok(g.box.hidden && g.local.hidden);
  g.navigator.onLine = true;
  g.events.online();
  assert.equal(g.loader.length, 1);
});

test("CMP controls clear pending guide ads and no fill replaces the creative once", () => {
  const g = guide();
  g.access(true);
  g.choice(grant, true);
  assert.equal(g.banners.requestNonPersonalizedAds, 1);
  g.choice({ ...grant, eventStatus: "cmpuishown" }, true);
  g.loader[0].onload();
  assert.ok(g.box.hidden);
  assert.equal(g.banners.pushes, 0);
  g.choice({ ...grant, eventStatus: "useractioncomplete" }, true);
  g.loader[1].onload();
  assert.ok(g.box.visibleSlot && g.local.hidden);
  g.noFill();
  assert.ok(!g.box.visibleSlot && !g.local.hidden);
  g.choice(grant, true);
  assert.equal(g.banners.pushes, 1);
  g.choice({ ...grant, purpose: { ...grant.purpose, consents: { 1: true, 3: true, 4: true } } }, true);
  assert.equal(g.banners.requestNonPersonalizedAds, 0);
  g.access(undefined);
  g.loader[2].onload();
  assert.ok(g.box.hidden && !g.box.visibleSlot);
  assert.equal(g.banners.pushes, 1);
});
