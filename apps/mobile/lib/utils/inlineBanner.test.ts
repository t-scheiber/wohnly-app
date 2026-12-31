import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { resolveAccess } from "../payments/access";
import { bannerRequestOptions } from "./bannerConsent";
import * as visibility from "./bannerVisibility";

// Render the actual component tree with inert native views and an in-memory
// SDK. No real ad module, device, timer, network or browser is involved.
const source = readFileSync(new URL("../../components/common/AdBanner.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

type Request = { onAdLoaded(): void; onAdFailedToLoad(): void; requestOptions: typeof bannerRequestOptions };

function renderer(platform: string) {
  const state = { free: true, focused: true, online: true, google: false, local: true, active: "active" };
  const links: string[] = [];
  let status = "loading";
  let onPress: (() => void) | undefined;
  let request: Request | undefined;
  type Props = { children?: unknown; accessibilityRole?: string; onPress?: () => void };
  function jsx(type: string | ((props: Props) => unknown), props: Props) {
    if (typeof type === "function") return type(props);
    if (type === "banner") request = props as typeof request;
    if (type === "pressable") {
      assert.equal(props.accessibilityRole, "link");
      onPress = props.onPress;
    }
    return props.children;
  }
  const doubles: Record<string, unknown> = {
    react: {
      useSyncExternalStore: (_: unknown, get: () => boolean) => get(),
      useEffect() {},
      // Past the launch delay. Keep the Google attempt's state across callbacks.
      useState: (initial: unknown) => initial === false ? [true] : [status,
        (next: string | ((value: string) => string)) => { status = typeof next === "function" ? next(status) : next; }],
    },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": {
      View: "view", Text: "text", Pressable: "pressable", Platform: { OS: platform },
      AppState: { get currentState() { return state.active; } },
      Linking: { openURL: async (url: string) => links.push(url) },
    },
    "expo-router": { useIsFocused: () => state.focused },
    "expo-network": { useNetworkState: () => ({ isConnected: state.online }) },
    "react-i18next": { useTranslation: () => ({ t: (key: string) => key }) },
    "lucide-react-native": { ExternalLink: "icon" },
    "@/constants/Colors": { Colors: { light: {} } },
    "@/hooks/use-color-scheme": { useColorScheme: () => "light" },
    "@/lib/utils/bannerConsent": { bannerRequestOptions },
    "@/lib/utils/bannerVisibility": visibility,
    "@/lib/hooks/usePro": { usePro: () => ({ canShowAds: state.free }) },
    "@/lib/hooks/useConsent": { useAdsReady: () => state.google, useLocalAdReady: () => state.local },
    "@/lib/ads": { bannerId: "demo", nativeAds: { BannerAd: "banner", BannerAdSize: {} } },
  };
  const component = {} as { AdBanner(props: object): unknown };
  runInNewContext(outputText, { exports: component, require: (id: string) => {
    assert.ok(Object.hasOwn(doubles, id), id);
    return doubles[id];
  } });
  function render(): { request?: Request; onPress?: () => void } {
    request = undefined;
    onPress = undefined;
    component.AdBanner({});
    assert.ok(!request || !onPress);
    return { request, onPress };
  }
  return { render, links, state };
}

for (const os of ["ios", "android"]) {
  test(os + " shows a single local link on denial, offline and no fill, with no automatic navigation", () => {
    const { state, render, links } = renderer(os);
    assert.ok(render().onPress);
    assert.deepEqual(links, []);
    render().onPress!();
    assert.deepEqual(links, ["https://mietfaden.thomasscheiber.com/"]);
    state.local = false;
    assert.deepEqual(render(), { request: undefined, onPress: undefined });
    state.google = true;
    state.online = false;
    assert.ok(render().onPress);
    state.online = true;
    const pending = render().request!;
    assert.equal(pending.requestOptions.requestNonPersonalizedAdsOnly, true);
    pending.onAdFailedToLoad();
    pending.onAdLoaded();
    assert.ok(render().onPress);
    state.free = false;
    assert.deepEqual(render(), { request: undefined, onPress: undefined });
  });

  test(os + " hides both formats on protected views and unresolved ownership", () => {
    const { state, render } = renderer(os);
    const hidden = () => assert.deepEqual(render(), { request: undefined, onPress: undefined });
    for (const google of [true, false]) {
      Object.assign(state, { google, local: !google, free: true, focused: false });
      hidden();
      state.focused = true;
      state.active = "background";
      hidden();
      state.active = "active";
      const close = visibility.modalOpened();
      hidden();
      close();
      for (const other of [true, undefined]) {
        state.free = resolveAccess(false, other, "native").canShowAds;
        hidden();
      }
    }
  });
}

test("no native slot on web or desktop, with localized disclosure for every mobile locale", () => {
  assert.deepEqual(renderer("web").render(), { request: undefined, onPress: undefined });
  const dir = new URL("../../i18n/", import.meta.url);
  for (const file of readdirSync(dir).filter(name => name.endsWith(".json"))) {
    const { houseAd } = JSON.parse(readFileSync(new URL(file, dir), "utf8"));
    assert.ok(houseAd.label.trim() && houseAd.description.trim(), file);
  }
});
