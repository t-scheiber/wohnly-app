import { permitsBanner, type AdConsentInfo, type BannerConsentReader } from "./bannerConsent";

export type { AdConsentInfo } from "./bannerConsent";

interface Permission {
  status: string;
  granted: boolean;
  canAskAgain: boolean;
}

const authorized = (permission: Permission) =>
  permission.status === "granted" && permission.granted === true;

export interface AdConsentDeps extends BannerConsentReader {
  tracking: "android" | {
    read(): Promise<Permission>;
    request(): Promise<Permission>;
  };
  /** UMP requestInfoUpdate + loadAndShowConsentFormIfRequired. */
  gatherConsent(): Promise<unknown>;
  getConsentInfo(): Promise<AdConsentInfo | null | undefined>;
  showPrivacyOptionsForm(): Promise<unknown>;
  /** MobileAds().initialize(). */
  initializeSdk(): Promise<unknown>;
}

export interface AdConsentState {
  /** True once a confirmed-free account may request native ads. */
  adsReady: boolean;
  /** Only a bundled local placement may be shown. */
  localReady: boolean;
  /** True when UMP says the user must be able to reopen the consent form. */
  privacyOptionsRequired: boolean;
}

export function createAdConsentController(
  deps: AdConsentDeps,
  onChange: (state: AdConsentState) => void = () => {},
) {
  const state: AdConsentState = { adsReady: false, localReady: false, privacyOptionsRequired: false };
  let freeAccount = false;
  let active = true;
  let resume = false;
  let prompt: Promise<Permission> | null = null;
  // Every start, refresh or status change bumps the run. Older async work
  // that resolves later sees a different run and drops its result.
  let run = 0;
  let sdkStarted = false;
  let sdkStarting: Promise<boolean> | null = null;
  let gathering: Promise<boolean> | null = null;
  let privacyForm: Promise<void> | null = null;

  function update(next: Partial<AdConsentState>) {
    const merged = { ...state, ...next };
    if (
      merged.adsReady === state.adsReady &&
      merged.localReady === state.localReady &&
      merged.privacyOptionsRequired === state.privacyOptionsRequired
    ) {
      return;
    }
    Object.assign(state, merged);
    onChange({ ...state });
  }

  const isCurrent = (id: number) => id === run && freeAccount;

  function startSdk(): Promise<boolean> {
    if (sdkStarted) return Promise.resolve(true);
    if (!sdkStarting) {
      sdkStarting = deps.initializeSdk().then(
        () => {
          sdkStarted = true;
          return true;
        },
        () => {
          // Let the next run try again instead of caching the failure.
          sdkStarting = null;
          return false;
        },
      );
    }
    return sdkStarting;
  }

  // iOS can become inactive while displaying either system dialog. Defer
  // the next step until the app becomes active without reopening a dialog.
  function canProceed(id: number) {
    if (!isCurrent(id)) return false;
    if (!active) resume = true;
    return active;
  }

  async function hasTrackingPermission(id: number, info: AdConsentInfo) {
    const tracking = deps.tracking;
    if (tracking === "android") return true;
    // A regional exemption is not an affirmative choice on iOS.
    if (info.status !== "OBTAINED") return false;
    try {
      const current = await tracking.read();
      if (!canProceed(id)) return false;
      if (current.status !== "undetermined") return authorized(current);
      if (current.canAskAgain !== true) return false;
      prompt ??= tracking.request().finally(() => { prompt = null; });
      const result = await prompt;
      if (!authorized(result) || !canProceed(id)) return false;
      return authorized(await tracking.read());
    } catch {
      return false;
    }
  }

  async function applyConsentInfo(id: number, completed: boolean) {
    let info: AdConsentInfo | null | undefined;
    try {
      info = await deps.getConsentInfo();
    } catch {
      info = undefined;
    }
    if (!isCurrent(id)) return;

    // Keep Settings available after an error, even if the SDK still
    // reports a previous session's consent.
    if (info?.privacyOptionsRequirementStatus === "REQUIRED") {
      update({ privacyOptionsRequired: true });
    } else if (completed && info?.privacyOptionsRequirementStatus === "NOT_REQUIRED") {
      update({ privacyOptionsRequired: false });
    }
    if (!completed || !info || !await permitsBanner(info, deps)) {
      if (canProceed(id)) update({ adsReady: false, localReady: true });
      return;
    }
    if (!canProceed(id)) return;
    const permitted = await hasTrackingPermission(id, info);
    if (!canProceed(id)) return;
    if (!permitted) {
      update({ adsReady: false, localReady: true });
      return;
    }

    const started = await startSdk();
    if (!canProceed(id)) return;
    update({ adsReady: started, localReady: !started });
  }

  /** Gathers consent, then starts the SDK if UMP allows ad requests. */
  async function start() {
    if (!freeAccount) return;
    const id = ++run;
    if (!canProceed(id)) return;
    if (prompt) {
      await prompt.catch(() => {});
      if (!canProceed(id)) return;
    }
    // A free account can return while the previous form is still open.
    // Wait for dismissal before reading the new choice or showing another form.
    if (privacyForm) {
      await privacyForm.catch(() => {});
      if (!isCurrent(id)) return;
    }
    // Google's order: gather consent first (UMP shows the form only where
    // it is required, e.g. the EEA), then start the SDK and load ads.
    // A quick free -> unknown -> free flip reuses the form already open.
    if (!gathering) {
      gathering = deps.gatherConsent().then(
        () => true,
        () => false,
      ).finally(() => {
        gathering = null;
      });
    }
    const completed = await gathering;
    if (!isCurrent(id)) return;
    await applyConsentInfo(id, completed);
  }

  return {
    getState: (): AdConsentState => ({ ...state }),

    async setAppState(next: string | null) {
      active = next === "active";
      if (!active) {
        if (next !== "inactive" || state.adsReady || state.localReady) {
          run++;
          resume = true;
          update({ adsReady: false, localReady: false });
        }
        return;
      }
      if (!resume) return;
      resume = false;
      await start();
    },

    /**
     * Pass the latest confirmed-free status. Turning it on gathers consent;
     * turning it off hides ads at once and cancels work still in flight.
     */
    setFreeAccount(next: boolean): Promise<void> {
      if (next === freeAccount) return Promise.resolve();
      freeAccount = next;
      run++;
      if (!next) {
        resume = false;
        update({ adsReady: false, localReady: false });
        return Promise.resolve();
      }
      return start();
    },

    /** Re-opens Google's consent form, then re-applies the user's choice. */
    showPrivacyOptions(): Promise<void> {
      // A second presentation can fail immediately and restore a banner
      // beneath the first form while the user is still editing their choice.
      if (privacyForm) return privacyForm;
      // Hide ads while the choice may be changing, and cancel older runs.
      const id = ++run;
      update({ adsReady: false, localReady: false });
      let completed = false;
      privacyForm = (async () => {
        if (gathering) await gathering;
        if (prompt) await prompt.catch(() => {});
        if (id !== run) return;
        await deps.showPrivacyOptionsForm();
        completed = true;
      })().finally(async () => {
        privacyForm = null;
        if (isCurrent(id)) await applyConsentInfo(id, completed);
      });
      return privacyForm;
    },
  };
}

export type AdConsentController = ReturnType<typeof createAdConsentController>;
