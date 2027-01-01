import assert from "node:assert/strict";

// Pin the published wording for both the shared app route and the compiled site.
const notice = "Google ads are off on our public guides. Google provides the consent form. To decide whether to show a promotion, we check your session and billing records while the guide is open. Only a confirmed free account can see a link to Mietfaden, a tool for checking rent changes in Austria. The link opens only when you follow it. We store a yes or no flag on your account until account deletion. Only a new web sign-up can turn it on. Signing in to an app or starting checkout turns it off permanently, even if you cancel. The guide gets no account details. These checks do not send your identity or billing records to Google or Mietfaden.";

export function checkGuidePrivacy(text, adsReady, date = "2026-12-31") {
  assert.notEqual(adsReady, "true", "Update the guide privacy notice before enabling Google ads.");
  assert.equal(text.split(notice).length, 2, "Expected exactly one current guide privacy notice.");
  assert.doesNotMatch(text, /Google AdSense: shows ads in some of the public guides/, "Outdated guide privacy notice.");
  assert.ok(text.includes(date), "Review the privacy policy date.");
}
