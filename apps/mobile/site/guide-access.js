// Access stays in memory on this page. Events may invalidate a decision,
// never grant it. Re-check immediately before a delayed slot or fallback.
export function subscribeGuideAccess(notify) {
  let epoch = 0;
  let controller;
  let stream;
  let handle;
  let expiry;
  let renewal;
  let visible = true;
  let enabled = false;
  let until = 0;
  const foreground = () => enabled && visible && document.visibilityState === "visible" &&
    document.hasFocus() && navigator.onLine === true;

  function hide() {
    epoch++;
    handle = undefined;
    stream?.close();
    stream = undefined;
    controller?.abort();
    clearTimeout(expiry);
    clearTimeout(renewal);
    until = 0;
    notify(false);
  }

  async function check() {
    if (!handle || !foreground() || (until && performance.now() >= until)) return hide();
    controller?.abort();
    clearTimeout(renewal);
    const id = ++epoch;
    const request = new AbortController();
    controller = request;
    const start = performance.now();
    const timeout = setTimeout(() => { if (id === epoch) hide(); }, 3000);
    request.signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
    try {
      const response = await fetch("https://api.wohnly.app/api/guide-access", {
        headers: { "X-Guide-Stream": handle },
        credentials: "include", cache: "no-store", redirect: "error",
        referrerPolicy: "no-referrer", signal: request.signal,
      });
      if (id !== epoch) return;
      if (response.status !== 200 || response.redirected ||
          !/^application\/json(?:;|$)/i.test(response.headers.get("content-type") ?? "") ||
          !response.headers.get("cache-control")?.toLowerCase().split(",").some(v => v.trim() === "no-store")) return hide();
      const data = await response.json();
      if (id !== epoch) return;
      const now = performance.now();
      if (!foreground() || now - start >= 3000 || (until && now >= until) ||
          data?.eligible !== true || Object.keys(data).length !== 1) return hide();
      clearTimeout(expiry);
      until = start + 10000;
      expiry = setTimeout(hide, until - now);
      renewal = setTimeout(check, 5000);
      notify(true);
      return true;
    } catch {
      if (id === epoch) hide();
    } finally {
      clearTimeout(timeout);
    }
  }

  function resume() {
    if (!foreground()) return hide();
    if (until && performance.now() >= until) hide();
    if (stream || typeof EventSource !== "function") return;
    const source = new EventSource("https://api.wohnly.app/api/guide-access", { withCredentials: true });
    stream = source;
    expiry = setTimeout(hide, 3000);
    source.onerror = () => { if (stream === source) hide(); };
    source.onmessage = event => {
      if (stream !== source) return;
      if (event.data !== "true" || handle || !/^[a-f0-9-]{36}$/.test(event.lastEventId) || !foreground()) return hide();
      clearTimeout(expiry);
      handle = event.lastEventId;
      void check();
    };
  }
  window.addEventListener("pagehide", () => { visible = false; hide(); });
  window.addEventListener("pageshow", () => { visible = true; resume(); });
  document.addEventListener("visibilitychange", resume);
  // An embedded frame can take focus while this document stays active.
  window.addEventListener("blur", () => {
    setTimeout(() => { if (!document.hasFocus()) hide(); }, 0);
  });
  window.addEventListener("focus", resume);
  window.addEventListener("offline", hide);
  window.addEventListener("online", resume);
  window.addEventListener("storage", hide);
  return {
    setEnabled(value) {
      enabled = value;
      hide();
      if (enabled) resume();
    },
    check,
  };
}
