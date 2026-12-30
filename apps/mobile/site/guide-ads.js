// Included only on the four public guides. The CMP stays independent of
// the ad loader. The guide must not infer ownership from cookies or a URL.
export function startGuideAds(subscribeAccess, googleMode) {
  const box = document.querySelector("[data-guide-ad]");
  const local = box.querySelector("a");
  const template = box.querySelector("template");
  let confirmedFree = false;
  let mode = "hidden";
  let displayed = "hidden";
  let reset = () => {};

  function render() {
    const next = !confirmedFree || mode === "hidden" ? "hidden"
      : navigator.onLine === false ? "local" : mode;
    if (displayed === next) return;
    reset();
    reset = () => {};
    displayed = next;
    box.hidden = next === "hidden";
    local.hidden = next !== "local";
    if (next === "hidden" || next === "local") return;

    // Never queue an ad push before the library is ready. A choice can
    // change while the script, the creative or its fill status is pending.
    let active = true;
    const slot = template.content.firstElementChild.cloneNode(true);
    const ads = window.adsbygoogle = window.adsbygoogle || [];
    ads.pauseAdRequests = 1;
    ads.requestNonPersonalizedAds = next === "personalized" ? 0 : 1;
    let script;
    const failed = () => {
      if (!active) return;
      reset();
      local.hidden = false;
    };
    const timeout = setTimeout(failed, 12000);
    const observer = new MutationObserver(() => {
      if (!active) return;
      if (slot.dataset.adStatus === "unfilled") failed();
      if (slot.dataset.adStatus === "filled") clearTimeout(timeout);
    });
    reset = () => {
      active = false;
      clearTimeout(timeout);
      observer.disconnect();
      window.adsbygoogle.pauseAdRequests = 1;
      slot.remove();
      script?.remove();
    };
    function request() {
      if (!active) return;
      observer.observe(slot, { attributes: true, attributeFilter: ["data-ad-status"] });
      box.append(slot);
      try {
        window.adsbygoogle.pauseAdRequests = 0;
        window.adsbygoogle.push({});
      } catch {
        failed();
      }
    }
    if (ads.loaded) {
      request();
    } else {
      script = document.createElement("script");
      script.async = true;
      script.crossOrigin = "anonymous";
      script.src = template.dataset.src;
      script.onload = request;
      script.onerror = failed;
      document.head.append(script);
    }
  }

  function onChoice(data, success) {
    mode = "hidden";
    if (!success || data?.cmpStatus === "error") {
      mode = "local";
    } else if (data?.cmpStatus === "loaded" &&
        ["tcloaded", "useractioncomplete"].includes(data.eventStatus)) {
      mode = "local";
      // Outside a verified TCF decision, other regional controls may
      // still apply. An absent vendor map is not permission.
      if (data.gdprApplies === true && data.vendor?.disclosedVendors?.[755] === true &&
          data.publisher?.restrictions && typeof data.tcString === "string" &&
          /^C[\w-]{41,}(?:\.[\w-]+)+$/.test(data.tcString)) {
        mode = googleMode({
          consent: id => data.purpose?.consents?.[id],
          interest: id => data.purpose?.legitimateInterests?.[id],
          vendorConsent: data.vendor.consents?.[755],
          vendorInterest: data.vendor.legitimateInterests?.[755],
          restriction: id => data.publisher.restrictions[id]?.[755],
        }, true);
      }
    }
    render();
  }

  subscribeAccess(free => {
    confirmedFree = free === true;
    render();
  });
  const googlefc = window.googlefc = window.googlefc || {};
  googlefc.callbackQueue = googlefc.callbackQueue || [];
  googlefc.callbackQueue.push({ CONSENT_API_READY: () => {
    if (typeof window.__tcfapi === "function") window.__tcfapi("addEventListener", 2, onChoice);
  } });
  window.addEventListener("offline", render);
  window.addEventListener("online", render);
  window.addEventListener("pagehide", () => {
    confirmedFree = false;
    render();
  });
}
