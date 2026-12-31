/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import {
  createAdConsentController,
  type AdConsentDeps,
  type AdConsentInfo,
} from "./adConsentController";

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void };
function deferred<T = unknown>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const ALLOWED: AdConsentInfo = { status: "OBTAINED", canRequestAds: true, privacyOptionsRequirementStatus: "REQUIRED" };
const accepted = {
  vendorsDisclosed: new Set([755]),
  purposeConsents: new Set([1]),
  vendorConsents: new Set([755]),
  purposeLegitimateInterests: new Set([2, 7, 9, 10]),
  vendorLegitimateInterests: new Set([755]),
  publisherRestrictions: { getRestrictionType: () => undefined },
};
const DENIED: AdConsentInfo = { canRequestAds: false, privacyOptionsRequirementStatus: "REQUIRED" };

function setup(overrides: Partial<AdConsentDeps> = {}) {
  const calls = { gather: 0, info: 0, form: 0, init: 0 };
  const deps: AdConsentDeps = {
    tracking: "android",
    gatherConsent: async () => void calls.gather++,
    getConsentInfo: async () => (calls.info++, ALLOWED),
    getGdprApplies: async () => true,
    getTCString: async () => "C" + "A".repeat(55) + ".IABC",
    getPurposeConsents: async () => "10000000000",
    getPurposeLegitimateInterests: async () => "01000010110",
    getTCModel: async () => accepted,
    showPrivacyOptionsForm: async () => void calls.form++,
    initializeSdk: async () => void calls.init++,
  };
  const wrap = <K extends Exclude<keyof AdConsentDeps, "tracking">>(key: K): AdConsentDeps[K] => {
    const base = deps[key];
    const override = overrides[key];
    if (!override) return base;
    return (async () => {
      await base();
      return override();
    }) as AdConsentDeps[K];
  };
  const controller = createAdConsentController({
    tracking: overrides.tracking ?? deps.tracking,
    gatherConsent: wrap("gatherConsent"),
    getGdprApplies: overrides.getGdprApplies ?? deps.getGdprApplies,
    getTCString: overrides.getTCString ?? deps.getTCString,
    getPurposeConsents: overrides.getPurposeConsents ?? deps.getPurposeConsents,
    getPurposeLegitimateInterests: overrides.getPurposeLegitimateInterests ?? deps.getPurposeLegitimateInterests,
    getTCModel: overrides.getTCModel ?? deps.getTCModel,
    getConsentInfo: overrides.getConsentInfo
      ? async () => (calls.info++, overrides.getConsentInfo!())
      : deps.getConsentInfo,
    showPrivacyOptionsForm: wrap("showPrivacyOptionsForm"),
    initializeSdk: wrap("initializeSdk"),
  });
  return { controller, calls };
}

test("a confirmed free account with canRequestAds and a started SDK gets ads", async () => {
  const { controller, calls } = setup();
  await controller.setFreeAccount(true);
  assert.deepEqual(controller.getState(), { adsReady: true, localReady: false, privacyOptionsRequired: true });
  assert.deepEqual(calls, { gather: 1, info: 1, form: 0, init: 1 });
});

test("paid and unknown accounts never gather consent or start the SDK", async () => {
  const { controller, calls } = setup();
  await controller.setFreeAccount(false);
  assert.equal(controller.getState().adsReady, false);
  assert.deepEqual(calls, { gather: 0, info: 0, form: 0, init: 0 });
});

test("missing, incomplete or failed consent info blocks ads", async () => {
  const cases: (() => Promise<AdConsentInfo | null | undefined>)[] = [
    async () => undefined,
    async () => null,
    async () => ({}),
    async () => ({ canRequestAds: "true" }),
    async () => DENIED,
    async () => {
      throw new Error("offline");
    },
  ];
  for (const getConsentInfo of cases) {
    const { controller, calls } = setup({ getConsentInfo });
    await controller.setFreeAccount(true);
    assert.equal(controller.getState().adsReady, false);
    assert.equal(calls.init, 0, "SDK must not start without canRequestAds");
  }
});

test("a failed consent update never reuses cached permission", async () => {
  const { controller, calls } = setup({
    gatherConsent: async () => {
      throw new Error("offline");
    },
  });
  await controller.setFreeAccount(true);
  assert.equal(calls.init, 0);
  assert.deepEqual(controller.getState(), { adsReady: false, localReady: true, privacyOptionsRequired: true });
});

test("a failed SDK start blocks ads and is retried on the next run", async () => {
  let fail = true;
  const { controller, calls } = setup({
    initializeSdk: async () => {
      if (fail) throw new Error("init failed");
    },
  });
  await controller.setFreeAccount(true);
  assert.equal(controller.getState().adsReady, false);

  fail = false;
  await controller.showPrivacyOptions();
  assert.equal(controller.getState().adsReady, true);
  assert.equal(calls.init, 2);
});

test("becoming paid while consent is gathering cancels the stale run", async () => {
  const gate = deferred<void>();
  const { controller, calls } = setup({ gatherConsent: () => gate.promise });
  const starting = controller.setFreeAccount(true);
  await controller.setFreeAccount(false);
  gate.resolve();
  await starting;
  assert.equal(controller.getState().adsReady, false);
  assert.equal(calls.init, 0);
});

test("becoming paid while the SDK starts keeps ads off", async () => {
  const gate = deferred<void>();
  const { controller } = setup({ initializeSdk: () => gate.promise });
  const starting = controller.setFreeAccount(true);
  await new Promise((r) => setImmediate(r));
  await controller.setFreeAccount(false);
  gate.resolve();
  await starting;
  assert.equal(controller.getState().adsReady, false);
});

test("becoming paid after ads were ready hides them at once", async () => {
  const { controller } = setup();
  await controller.setFreeAccount(true);
  assert.equal(controller.getState().adsReady, true);
  await controller.setFreeAccount(false);
  assert.equal(controller.getState().adsReady, false);
});

test("a quick free, unknown, free flip reuses the open consent form", async () => {
  const gate = deferred<void>();
  const { controller, calls } = setup({ gatherConsent: () => gate.promise });
  const first = controller.setFreeAccount(true);
  await controller.setFreeAccount(false);
  const second = controller.setFreeAccount(true);
  gate.resolve();
  await Promise.all([first, second]);
  assert.equal(calls.gather, 1);
  assert.equal(controller.getState().adsReady, true);
});

test("withdrawing consent in the privacy options form turns ads off", async () => {
  let info: AdConsentInfo = ALLOWED;
  const { controller, calls } = setup({ getConsentInfo: async () => info });
  await controller.setFreeAccount(true);
  assert.equal(controller.getState().adsReady, true);

  info = DENIED;
  await controller.showPrivacyOptions();
  assert.equal(controller.getState().adsReady, false);
  assert.equal(calls.form, 1);
});

test("privacy options cancel an older startup run that resolves later", async () => {
  const startupInfo = deferred<AdConsentInfo>();
  let first = true;
  const { controller } = setup({
    getConsentInfo: () => {
      if (first) {
        first = false;
        return startupInfo.promise;
      }
      return Promise.resolve(DENIED);
    },
  });
  const starting = controller.setFreeAccount(true);
  await new Promise((r) => setImmediate(r));
  await controller.showPrivacyOptions();
  startupInfo.resolve(ALLOWED);
  await starting;
  assert.equal(controller.getState().adsReady, false);
});

test("a failed privacy form leaves ads blocked and allows retry", async () => {
  const { controller } = setup({
    showPrivacyOptionsForm: async () => {
      throw new Error("no form");
    },
  });
  await controller.setFreeAccount(true);
  await assert.rejects(controller.showPrivacyOptions(), /no form/);
  assert.deepEqual(controller.getState(), { adsReady: false, localReady: true, privacyOptionsRequired: true });
});

test("privacy options for a non-free account never start ads", async () => {
  const { controller, calls } = setup();
  await controller.showPrivacyOptions();
  assert.equal(controller.getState().adsReady, false);
  assert.equal(calls.form, 1);
  assert.equal(calls.init, 0);
});

test("a failed consent info read keeps the settings entry visible", async () => {
  let fail = false;
  const { controller } = setup({
    getConsentInfo: async () => {
      if (fail) throw new Error("offline");
      return ALLOWED;
    },
  });
  await controller.setFreeAccount(true);
  fail = true;
  await controller.showPrivacyOptions();
  assert.deepEqual(controller.getState(), { adsReady: false, localReady: true, privacyOptionsRequired: true });
});

test("repeat privacy taps share one form and keep ads hidden until dismissal", async () => {
  const dismissal = deferred<void>();
  const { controller, calls } = setup({ showPrivacyOptionsForm: () => dismissal.promise });
  await controller.setFreeAccount(true);
  const first = controller.showPrivacyOptions();
  const second = controller.showPrivacyOptions();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.form, 1);
  assert.equal(controller.getState().adsReady, false);
  assert.equal(calls.info, 1);
  dismissal.resolve();
  await Promise.all([first, second]);
  assert.equal(calls.info, 2);
  assert.equal(controller.getState().adsReady, true);
});

test("returning to free waits for an open privacy form before gathering again", async () => {
  const dismissal = deferred<void>();
  const { controller, calls } = setup({ showPrivacyOptionsForm: () => dismissal.promise });
  await controller.setFreeAccount(true);
  const editing = controller.showPrivacyOptions();
  await controller.setFreeAccount(false);
  const resume = controller.setFreeAccount(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.gather, 1);
  assert.equal(controller.getState().adsReady, false);
  dismissal.resolve();
  await Promise.all([editing, resume]);
  assert.equal(calls.gather, 2);
  assert.equal(controller.getState().adsReady, true);
});

test("canRequestAds after rejection or partial consent is not enough to start the SDK", async () => {
  for (const getTCModel of [
    async () => ({ ...accepted, vendorConsents: new Set([1]) }),
    async () => ({ ...accepted, purposeConsents: new Set([3, 4]) }),
    async () => ({ ...accepted, purposeConsents: new Set<number>(), vendorConsents: new Set<number>() }),
    async () => { throw new Error("invalid consent string"); },
  ]) {
    const { controller, calls } = setup({ getTCModel });
    await controller.setFreeAccount(true);
    assert.deepEqual(controller.getState(), { adsReady: false, localReady: true, privacyOptionsRequired: true });
    assert.equal(calls.init, 0);
  }
});

test("withdrawal blocks an initialized SDK's banners even when UMP still allows requests", async () => {
  let model = accepted;
  const { controller, calls } = setup({ getTCModel: async () => model });
  await controller.setFreeAccount(true);
  assert.equal(controller.getState().adsReady, true);
  model = { ...accepted, vendorConsents: new Set() };
  await controller.showPrivacyOptions();
  assert.equal(controller.getState().adsReady, false);
  await controller.setFreeAccount(false);
  await controller.setFreeAccount(true);
  assert.equal(controller.getState().adsReady, false);
  model = accepted;
  await controller.showPrivacyOptions();
  assert.equal(controller.getState().adsReady, true);
  assert.equal(calls.init, 1);
});

test("a late consent string cannot start the SDK after an upgrade or a new choice", async () => {
  for (const upgrade of [true, false]) {
    const read = deferred<typeof accepted>();
    const started = deferred<void>();
    let first = true;
    const { controller, calls } = setup({
      getTCModel: async () => {
        if (!first) return { ...accepted, purposeConsents: new Set<number>() };
        first = false;
        started.resolve();
        return read.promise;
      },
    });
    const initial = controller.setFreeAccount(true);
    await started.promise;
    if (upgrade) await controller.setFreeAccount(false);
    else await controller.showPrivacyOptions();
    read.resolve(accepted);
    await initial;
    assert.equal(controller.getState().adsReady, false);
    assert.equal(calls.init, 0);
  }
});

test("only an explicit and consistent not-required result can bypass the consent string", async () => {
  const exempt = { ...ALLOWED, status: "NOT_REQUIRED", privacyOptionsRequirementStatus: "NOT_REQUIRED" };
  for (const [info, applies, allowed] of [
    [exempt, false, true],
    [exempt, true, false],
    [{ ...exempt, status: "UNKNOWN" }, false, false],
    [{ ...exempt, status: "REQUIRED" }, false, false],
    [{ ...exempt, privacyOptionsRequirementStatus: "REQUIRED" }, false, false],
    [{ ...exempt, canRequestAds: false }, false, false],
    [ALLOWED, false, false],
  ] as const) {
    let reads = 0;
    const { controller, calls } = setup({
      getConsentInfo: async () => info,
      getGdprApplies: async () => applies,
      getTCString: async () => null,
      getPurposeConsents: async () => "",
      getPurposeLegitimateInterests: async () => "",
      getTCModel: async () => { reads++; return accepted; },
    });
    await controller.setFreeAccount(true);
    assert.equal(controller.getState().adsReady, allowed);
    assert.equal(calls.init, Number(allowed));
    assert.equal(reads, 0);
  }
});

test("conflicting raw records, missing disclosure and malformed choices only allow a local banner", async () => {
  for (const overrides of [
    { getPurposeConsents: async () => "00000000000" },
    { getPurposeConsents: async () => "1" },
    { getPurposeLegitimateInterests: async () => "00000000000" },
    { getPurposeLegitimateInterests: async () => "0100001011X" },
    { getTCString: async () => "truncated" },
    { getTCString: async () => null },
    { getTCModel: async () => ({ ...accepted, vendorsDisclosed: new Set<number>() }) },
    { getTCModel: async () => ({ ...accepted, vendorLegitimateInterests: new Set<number>() }) },
    {
      getGdprApplies: async () => false,
      getConsentInfo: async () => ({ ...ALLOWED, status: "NOT_REQUIRED", privacyOptionsRequirementStatus: "NOT_REQUIRED" }),
    },
  ]) {
    const { controller, calls } = setup(overrides);
    await controller.setFreeAccount(true);
    assert.equal(controller.getState().localReady, true);
    assert.equal(calls.init, 0);
  }
});

test("no house ad during a form, after an upgrade or after a stale dismissal", async () => {
  const dismissal = deferred<void>();
  const { controller } = setup({ getConsentInfo: async () => DENIED, showPrivacyOptionsForm: () => dismissal.promise });
  await controller.setFreeAccount(true);
  assert.equal(controller.getState().localReady, true);
  const form = controller.showPrivacyOptions();
  assert.equal(controller.getState().localReady, false);
  await controller.setFreeAccount(false);
  dismissal.resolve();
  await form;
  assert.equal(controller.getState().localReady, false);
});

const granted = { status: "granted", granted: true, canAskAgain: false };
const denied = { status: "denied", granted: false, canAskAgain: false };
const undecided = { status: "undetermined", granted: false, canAskAgain: true };

test("iOS requires explicit Google consent before asking Apple, even if UMP permits limited ads", async () => {
  for (const overrides of [
    { getConsentInfo: async () => DENIED },
    { getGdprApplies: async () => false, getConsentInfo: async () => ({
      ...ALLOWED, status: "NOT_REQUIRED", privacyOptionsRequirementStatus: "NOT_REQUIRED",
    }) },
    { getTCModel: async () => ({ ...accepted, vendorConsents: new Set<number>() }) },
    { getTCModel: async () => ({ ...accepted, purposeConsents: new Set<number>() }) },
    { gatherConsent: async () => { throw new Error("offline"); } },
  ]) {
    let reads = 0;
    const { controller, calls } = setup({
      ...overrides, tracking: { read: async () => (reads++, undecided), request: async () => granted },
    });
    await controller.setFreeAccount(true);
    assert.equal(reads, 0);
    assert.equal(calls.init, 0);
    assert.equal(controller.getState().adsReady, false);
  }
});

test("denied, restricted, unavailable or inconsistent Apple permission hides ads without prompting", async () => {
  for (const read of [
    async () => denied, async () => ({ ...denied, status: "restricted" }),
    async () => ({ ...undecided, canAskAgain: false }), async () => ({ ...granted, granted: false }),
    async () => { throw new Error("unavailable"); },
  ]) {
    let prompts = 0;
    const { controller, calls } = setup({ tracking: { read, request: async () => (prompts++, granted) } });
    await controller.setFreeAccount(true);
    assert.equal(prompts, 0);
    assert.equal(calls.init, 0);
    assert.equal(controller.getState().adsReady, false);
  }
});

test("iOS checks the prompt result and current permission before starting ads", async () => {
  for (const [result, current, expected] of [
    [granted, granted, true], [granted, denied, false], [denied, granted, false], [undecided, undecided, false],
  ] as const) {
    let prompts = 0;
    const { controller, calls } = setup({ tracking: {
      read: async () => prompts ? current : undecided,
      request: async () => (prompts++, result),
    } });
    await controller.setFreeAccount(true);
    assert.equal(prompts, 1);
    assert.equal(controller.getState().adsReady, expected);
    assert.equal(controller.getState().localReady, !expected);
    assert.equal(calls.init, Number(expected));
  }
});

test("returning from Settings rechecks Apple permission and never reuses a stale grant", async () => {
  let choice = granted;
  const { controller, calls } = setup({ tracking: {
    read: async () => choice, request: async () => { throw new Error("unexpected prompt"); },
  } });
  await controller.setAppState("inactive");
  await controller.setFreeAccount(true);
  assert.equal(calls.gather, 0);
  await controller.setAppState("active");
  assert.equal(controller.getState().adsReady, true);
  await controller.setAppState("inactive");
  assert.equal(controller.getState().adsReady, false);
  await controller.setAppState("background");
  choice = denied;
  await controller.setAppState("active");
  assert.equal(controller.getState().adsReady, false);
  assert.equal(controller.getState().localReady, true);
  await controller.setAppState("inactive");
  assert.equal(controller.getState().localReady, false);
  choice = granted;
  await controller.setAppState("active");
  assert.equal(controller.getState().adsReady, true);
  assert.equal(calls.init, 1);
});

test("an Apple dialog can temporarily deactivate the app, but an upgrade cancels its result", { timeout: 3000 }, async () => {
  for (const upgrade of [false, true]) {
    const prompt = deferred<typeof granted>();
    const started = deferred<void>();
    let prompts = 0;
    const { controller, calls } = setup({ tracking: {
      read: async () => prompts ? granted : undecided,
      request: async () => { prompts++; started.resolve(); return prompt.promise; },
    } });
    const first = controller.setFreeAccount(true);
    await started.promise;
    await controller.setAppState("inactive");
    if (upgrade) await controller.setFreeAccount(false);
    prompt.resolve(granted);
    await first;
    assert.equal(calls.init, 0);
    await controller.setAppState("active");
    assert.equal(controller.getState().adsReady, !upgrade);
    assert.equal(prompts, 1);
    assert.equal(calls.init, Number(!upgrade));
  }
});

test("changing Google consent while Apple permission is being read cancels the prompt", { timeout: 3000 }, async () => {
  const reading = deferred<void>();
  const result = deferred<typeof undecided>();
  let prompts = 0;
  let consent = accepted;
  const { controller, calls } = setup({
    getTCModel: async () => consent,
    tracking: {
      read: async () => { reading.resolve(); return result.promise; },
      request: async () => (prompts++, granted),
    },
  });
  const first = controller.setFreeAccount(true);
  await reading.promise;
  consent = { ...accepted, vendorConsents: new Set<number>() };
  await controller.showPrivacyOptions();
  result.resolve(undecided);
  await first;
  assert.equal(prompts, 0);
  assert.equal(calls.init, 0);
  assert.equal(controller.getState().adsReady, false);
});
