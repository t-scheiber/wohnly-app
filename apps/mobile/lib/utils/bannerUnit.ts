// Google adaptive demo units. Never substitute a live unit for a missing,
// misconfigured or wrong-platform SDK test ID.
const demo = {
  ios: "ca-app-pub-3940256099942544/2435281174",
  android: "ca-app-pub-3940256099942544/9214589741",
};

export function demoBannerUnit(platform: string, sdkTestId: unknown): string | undefined {
  if (platform !== "ios" && platform !== "android") return;
  return sdkTestId === demo[platform] ? demo[platform] : undefined;
}
