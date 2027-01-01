const assert = require("node:assert/strict");
const path = require("node:path");
const expo = require("@expo/metro-config/babel-transformer");

// Keep a single route for direct links and in-app navigation. The packaged
// screen describes its own version. Apply these edits in memory for the site.
function publicPolicy(source) {
  function replace(from, to) {
    assert.equal(source.split(from).length, 2, "Review the public policy against the updated app screen.");
    source = source.replace(from, to);
  }

  replace('const EFFECTIVE_DATE = "2026-12-31"', 'const EFFECTIVE_DATE = "2027-01-01"');
  replace("Effective date: {EFFECTIVE_DATE}", "Effective date: {EFFECTIVE_DATE} · Web policy 1.9.1");
  replace("mobile app and website", "mobile and desktop apps and website");
  replace("Profile picture (optional)", "Your sign-in provider may give us a link to your profile picture. We save the link with your account.");
  replace("Household name and membership information", "Household names, members, nicknames and the email addresses you invite");
  replace("On iPhone, iPad and Android, RevenueCat receives your Wohnly user ID to check whether you have Pro and to handle purchases and restores.",
    "On iPhone, iPad and Android, RevenueCat uses your Wohnly account ID and purchase history to check Pro access, handle purchases and restores, and report purchase trends to us.");
  replace("On the free plan, Wohnly requests only non-personalized ads from Google AdMob.",
    "The free mobile app uses Google AdMob. The desktop apps do not show Google ads.");
  replace("On iPhone and iPad, Wohnly requests a Google ad only if you consent to device storage",
    `On iPhone and iPad, Wohnly 1.7.1 does not ask for Apple tracking permission.
            It can request ads when Google permits, even if you decline personalized ads.
            Google may personalize ads depending on your choices and device settings.
          </Bullet>
          <Bullet colors={colors}>
            Starting with version 1.8.0 on iPhone and iPad, Wohnly requests only non-personalized
            Google ads. It requests them only if you consent to device storage`);
  replace("On Android, Wohnly can request Google ads without a consent form if Google confirms that",
    "On Android, Wohnly 1.8.0 and later versions request only non-personalized Google ads. They can do so without a consent form if Google confirms that");
  replace("When Google ads are unavailable or you decline permission, the free mobile app",
    "In version 1.8.0 and later, if Google ads are unavailable or you decline permission, the free mobile app");
  replace("remain for other household members without your account attached.",
    "remain visible to other household members. Shared expenses can keep your former account ID to identify who paid.");
  return source;
}

function checkPublicPolicy(text) {
  for (const phrase of [
    "Web policy 1.9.1", "Wohnly 1.7.1 does not ask for Apple tracking permission",
    "Starting with version 1.8.0 on iPhone and iPad", "your Wohnly account ID and purchase history",
    "Shared expenses can keep your former account ID",
  ]) assert.equal(text.split(phrase).length, 2, `Expected one public policy statement: ${phrase}`);
  assert.doesNotMatch(text, /On the free plan, Wohnly requests only non-personalized ads|without your account attached/);
}

exports.publicPolicy = publicPolicy;
exports.checkPublicPolicy = checkPublicPolicy;
exports.getCacheKey = expo.getCacheKey;
exports.transform = (args) => {
  const { platform, projectRoot } = args.options;
  if (platform === "web" && path.resolve(projectRoot, args.filename) === require.resolve("../app/privacy-policy.tsx")) {
    return expo.transform({ ...args, src: publicPolicy(args.src) });
  }
  return expo.transform(args);
};
