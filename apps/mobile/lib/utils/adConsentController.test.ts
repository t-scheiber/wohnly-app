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

const ALLOWED: AdConsentInfo = { canRequestAds: true, privacyOptionsRequirementStatus: "REQUIRED" };
const DENIED: AdConsentInfo = { canRequestAds: false, privacyOptionsRequirementStatus: "REQUIRED" };

function setup(overrides: Partial<AdConsentDeps> = {}) {
  const calls = { gather: 0, info: 0, form: 0, init: 0 };
  const deps: AdConsentDeps = {
    gatherConsent: async () => void calls.gather++,
    getConsentInfo: async () => (calls.info++, ALLOWED),
    showPrivacyOptionsForm: async () => void calls.form++,
    initializeSdk: async () => void calls.init++,
  };
  const wrap = <K extends keyof AdConsentDeps>(key: K): AdConsentDeps[K] => {
    const base = deps[key];
    const override = overrides[key];
    if (!override) return base;
    return (async () => {
      await base();
      return override();
    }) as AdConsentDeps[K];
  };
  const controller = createAdConsentController({
    gatherConsent: wrap("gatherConsent"),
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
  assert.deepEqual(controller.getState(), { adsReady: true, privacyOptionsRequired: true });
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

test("a failed consent gather still honours stored consent from getConsentInfo", async () => {
  const { controller } = setup({
    gatherConsent: async () => {
      throw new Error("offline");
    },
  });
  await controller.setFreeAccount(true);
  assert.equal(controller.getState().adsReady, true);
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

test("a privacy options form that fails to open restores consented ads and rethrows", async () => {
  const { controller } = setup({
    showPrivacyOptionsForm: async () => {
      throw new Error("no form");
    },
  });
  await controller.setFreeAccount(true);
  await assert.rejects(controller.showPrivacyOptions(), /no form/);
  assert.equal(controller.getState().adsReady, true);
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
  assert.deepEqual(controller.getState(), { adsReady: false, privacyOptionsRequired: true });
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
