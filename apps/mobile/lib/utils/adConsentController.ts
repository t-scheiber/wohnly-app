/**
 * Decides when native AdMob banners may load. Kept free of React Native
 * imports so the rules run under node tests.
 *
 * Banners load only when all of these hold for the latest run:
 * - the account is confirmed free (paid and still-unknown accounts get nothing),
 * - Google's UMP SDK returned consent info with canRequestAds === true,
 * - MobileAds().initialize() resolved.
 *
 * A declined EEA user still gets canRequestAds (limited or non-personalized
 * ads). The SDK reads the stored TCF choices itself, so no extra flag is set.
 */

export interface AdConsentInfo {
  canRequestAds?: unknown;
  privacyOptionsRequirementStatus?: unknown;
}

export interface AdConsentDeps {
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
  /** True when UMP says the user must be able to reopen the consent form. */
  privacyOptionsRequired: boolean;
}

export function createAdConsentController(
  deps: AdConsentDeps,
  onChange: (state: AdConsentState) => void = () => {},
) {
  const state: AdConsentState = { adsReady: false, privacyOptionsRequired: false };
  let freeAccount = false;
  // Every start, refresh or status change bumps the run. Older async work
  // that resolves later sees a different run and drops its result.
  let run = 0;
  let sdkStarted = false;
  let sdkStarting: Promise<boolean> | null = null;
  let gathering: Promise<void> | null = null;

  function update(next: Partial<AdConsentState>) {
    const merged = { ...state, ...next };
    if (
      merged.adsReady === state.adsReady &&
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

  async function applyConsentInfo(id: number) {
    let info: AdConsentInfo | null | undefined;
    try {
      info = await deps.getConsentInfo();
    } catch {
      info = undefined;
    }
    if (!isCurrent(id)) return;

    if (info) {
      update({
        privacyOptionsRequired: info.privacyOptionsRequirementStatus === "REQUIRED",
      });
    }
    // Missing or failed consent info is not permission to request ads.
    if (info?.canRequestAds !== true) {
      update({ adsReady: false });
      return;
    }

    const started = await startSdk();
    if (!isCurrent(id)) return;
    update({ adsReady: started });
  }

  /** Gathers consent, then starts the SDK if UMP allows ad requests. */
  async function start() {
    if (!freeAccount) return;
    const id = ++run;
    // Google's order: gather consent first (UMP shows the form only where
    // it is required, e.g. the EEA), then start the SDK and load ads.
    // A quick free -> unknown -> free flip reuses the form already open.
    if (!gathering) {
      gathering = deps.gatherConsent().then(
        () => {},
        () => {
          // Offline or form error. UMP may still hold the last session's
          // choice, which getConsentInfo reports below.
        },
      ).finally(() => {
        gathering = null;
      });
    }
    await gathering;
    if (!isCurrent(id)) return;
    await applyConsentInfo(id);
  }

  return {
    getState: (): AdConsentState => ({ ...state }),

    /**
     * Pass the latest confirmed-free status. Turning it on gathers consent;
     * turning it off hides ads at once and cancels work still in flight.
     */
    setFreeAccount(next: boolean): Promise<void> {
      if (next === freeAccount) return Promise.resolve();
      freeAccount = next;
      run++;
      if (!next) {
        update({ adsReady: false });
        return Promise.resolve();
      }
      return start();
    },

    /** Re-opens Google's consent form, then re-applies the user's choice. */
    async showPrivacyOptions(): Promise<void> {
      // Hide ads while the choice may be changing, and cancel older runs.
      const id = ++run;
      update({ adsReady: false });
      try {
        await deps.showPrivacyOptionsForm();
      } finally {
        // Re-read consent even when the form failed to open, so an error
        // does not leave a free account without its consented ads.
        if (isCurrent(id)) await applyConsentInfo(id);
      }
    },
  };
}

export type AdConsentController = ReturnType<typeof createAdConsentController>;
