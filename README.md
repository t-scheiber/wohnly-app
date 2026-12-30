# Wohnly

Wohnly is a household app for people who share a flat or a family home. One household holds the shared expenses, chores, shopping lists, calendar, todos and subscriptions of everyone who lives there. Titles, descriptions and similar text are encrypted on the device before they reach the server.

The app runs on iOS, iPadOS, Android, macOS, Windows and the web from one TypeScript codebase. The site is [wohnly.app](https://wohnly.app).

Where to get it:

- [App Store](https://apps.apple.com/app/wohnly/id6761035211) for iPhone, iPad and Mac
- [Microsoft Store](https://apps.microsoft.com/detail/9P5JTRSRMJPB) for Windows

The Android app is in closed testing on Google Play and has no public listing yet.

<p>
  <img src="iOSlistings/iPhone_screenshot_1.png" alt="Home screen with shortcuts to todos, shopping list, chores, finances, subscriptions and calendar" width="190">
  <img src="iOSlistings/iPhone_screenshot_3.png" alt="Calendar with filters for events, chores and bills" width="190">
  <img src="iOSlistings/iPhone_screenshot_7.png" alt="Settings with household members, device management and preferences" width="190">
</p>
<p>
  <img src="MacOSlistings/Mac_screenshot_1.png" alt="The macOS app showing the same home screen" width="580">
</p>

## What it does

Everything below is a route in `apps/api/src/routes` plus a screen in `apps/mobile/app`.

**Expenses.** A household member records an expense with an amount, a currency and a category. The split is equal, by percentage or by fixed amounts. Expenses can have line items, and each line item can be assigned to members. Expenses take file attachments. The phone can scan a receipt with on-device text recognition (Apple Vision on iOS, Google ML Kit on Android) and parse the result. The API computes balances per member, a simplified settle-up list of who pays whom, spending analytics by category and member, and an export. Rates for foreign currencies come from `open.er-api.com` and are cached in the database. A household has a base currency.

**Subscriptions.** Recurring bills (weekly, biweekly, monthly, quarterly or yearly) with an amount, a billing date and a split between members. Billing dates show up in the calendar.

**Chores.** A chore repeats daily, weekly, biweekly or monthly, with an effort weight from 1 to 5. It can rotate between the assigned members each cycle. Members complete chores, send a nudge to the assignees, and compare points on a leaderboard. An analytics endpoint summarises who did what.

**Shopping lists.** Items with quantities and a suggestions endpoint. A meal plan (breakfast, lunch, dinner, snack, with a recipe and an ingredient list) can push its ingredients to the shopping list.

**Todos.** Shared household todos with assignees, and a separate personal todo list that only its owner sees.

**Calendar.** Household events with attendees and reminders. The calendar also shows chores and bill dates. The app can read device calendars through `expo-calendar`. The API syncs both ways with Google Calendar.

**Members and households.** A user creates a household or joins by invitation code. The owner can change roles. A household has a break mode with a start and end date. Leaving a household needs an email confirmation. Deleting a household needs the approval of the other members. Account deletion is available in the app and through `DELETE /api/user/account`.

**Live updates and notifications.** The API pushes changes over server-sent events (`/api/stream`). Push tokens are stored for Expo push notifications.

**Widgets.** An iOS WidgetKit extension in `apps/mobile/targets/widget`, Android widgets through `react-native-android-widget`, and Windows widgets declared in `apps/desktop/manifest.json`. The API serves the widget data at `/api/widgets/todos`, `/calendar` and `/shopping`.

**Languages.** 42 languages, one JSON file each in `apps/mobile/i18n`.

**Pro.** An optional lifetime purchase named "Wohnly Pro" removes ads. Mobile purchases go through RevenueCat. The API also has RevenueCat and Stripe webhook routes. Free users see AdMob banners on native. The web and desktop apps have no ads. Only the public guides on wohnly.app include AdSense placements. Approval and delivery are pending.

## How the encryption works

The client code is in `apps/mobile/lib/crypto`. It uses libsodium, loaded through `react-native-libsodium` on native and `libsodium-wrappers` on web.

**What is encrypted.** `encrypt-service.ts` encrypts the free text of todos, shopping items, chores, events, expenses, expense attachments and subscriptions. For a todo that is the title and description. For an event it also includes the location. The client puts the fields into one JSON string, encrypts it with XChaCha20-Poly1305 using a random nonce, and stores the result in the original `title` or `name` column. The row also gets `encrypted = true`, the `nonce` and the `encryptionEpoch` of the key it used. The server cannot read those fields.

**What is not encrypted.** Amounts, currencies, dates, categories, frequencies, split types, member relations and the household structure stay readable. The API needs them to compute balances, send reminders and serve widgets. Meal plans encrypt the title, recipe and ingredients together with `encryptMealPlan`; the meal type and date stay readable so the week view can sort them. Pushing an encrypted meal's ingredients to the shopping list happens on the device, which encrypts each new item.

**Keys.** Each device generates an X25519 key pair on first use. The private key stays on the device, in `expo-secure-store` on native and IndexedDB on web. The household has one random symmetric key. The server only stores copies of that key that are sealed to a device's public key with `crypto_box_seal` (table `HouseholdKeyEnvelope`, one row per device and key epoch). A separate random personal key, sealed per device in the same way, covers a user's personal data.

**A new device.** A new device or a new member sends an access request (`POST /api/access/requests`) with its public key. The API creates a six digit code and stores only a SHA-256 hash of it. The code shows on the new device. The person types it in on another device of theirs that already holds the key. A household owner can also approve it, for someone whose only device was lost or removed. That device seals the household key to the new public key and sends the sealed key together with the code to `POST /api/access/requests/:id/approve`. The API compares the code in constant time and stores the envelope only if it matches. Five wrong tries expire the request, and the endpoint is rate limited. The new device then downloads its envelope and unseals it. Missing envelopes can also be uploaded later through `POST /api/households/:id/envelopes`.

**Removing a device or member.** The server deletes the device's sealed keys and records the removal in `RevokedHouseholdDevice`. No other device seals the key to it again until someone approves it with a new code. The app on the removed device deletes its stored keys the next time it opens. Removing a device also ends its owner's sessions, except the one that asked for it. A member who left can't load household data any more. The household key itself stays the same: the API has the endpoints and the table for moving to a new key epoch (`/epochs/rotate`, `/epochs/commit`, `EpochRotation`), but no client generates a new key yet. Someone who copied the key before being removed could still decrypt content if they also got hold of the stored data.

**Server side.** `apps/api/src/lib/crypto.ts` has an AES-256-GCM helper keyed by `ENCRYPTION_KEY`, meant for secrets the server itself has to store. No route calls it yet. The recovery steps for stuck key distribution are in `docs/ops`.

## The story

I wrote the first version of Wohnly as a progressive web app. I rebuilt it as a native app, partly because I wanted to find out what it takes to publish an app to the stores.

The history in this repository starts on 2026-03-17 with a `create-expo-app` template. Four days later, on 2026-03-21, one commit moves the app over from the earlier Next.js PWA, which the commit message calls "haushoit". It replaces Clerk with Better Auth, MySQL with PostgreSQL and the Next.js frontend with Expo and Hono. That commit already contains the XChaCha20-Poly1305 and X25519 code, and the app had two languages, English and German. The Tauri desktop wrapper arrived on 2026-03-28.

### What publishing took

This is what the repository shows, in order.

- **One build setup per platform.** Expo and EAS build the iOS and Android apps. Tauri builds the macOS and Windows apps from the same Expo web export. The web app is that export served by Caddy. The repo has 11 GitHub Actions workflows, including four for macOS App Store Connect.
- **First review, April 2026.** The first iOS submission, version 1.2.0 build 8, was rejected on 2026-04-14. The review cited four guidelines: an unreachable support URL, buttons that failed on an iPad Air, unclear camera and photo purpose strings, and an error in the in-app purchase screen. A commit the same day is titled "resolve App Store, MS Store, and Play Store submission issues".
- **Version numbers.** On 2026-04-18 I switched EAS to remote version numbers (`appVersionSource: remote`) because CI builds collided. The release commits then run through 1.3.2 and 1.3.3 (2026-05-19), 1.3.4 (2026-06-21), 1.3.5 (2026-07-18), 1.4.0 (2026-09-22), 1.5.0, 1.5.1, 1.6.0 and 1.7.0 (2026-12-22).
- **Windows.** The first plan was an MSI installer. On 2026-04-07 I dropped MSI for NSIS and removed an Azure Trusted Signing step, because the Microsoft Store signs packages itself. On 2026-04-10 Windows distribution moved to an MSIX package for the Microsoft Store (`apps/desktop/build-msix.ps1`). The workflow uploads it as an artifact, and I upload it by hand in Partner Center, because the Store account has no Microsoft Entra tenant for automated publishing.
- **Desktop updater.** Direct-download builds of the desktop app check `latest.json` on the `desktop-latest` GitHub release and verify a signature. The Mac App Store build sets `createUpdaterArtifacts` to false and has no updater, because the Store delivers updates.
- **Code signing.** The macOS workflow signs and notarizes the app. The repository's `.gitignore` excludes signing material such as `.p8`, `.p12` and `.mobileprovision` files.
- **Mac App Store review.** `docs/app-store/macos-review-notes.md` has seven entries between 2026-05-29 and 2026-08-10, with builds from 1.3.3 to 1.3.12. The first rejections were about Sign in with Apple opening a browser. The later ones were about the native sign-in failing. The fix was a native `AuthenticationServices` sheet, an in-app fallback and Better Auth's bearer token plugin. The last round also found a Sign Out button that did nothing, because WKWebView did not show a browser `confirm()` dialog. In August I added the four `asc-macos-*` workflows to resubmit, inspect TestFlight builds and upload a candidate gated on a checksum.
- **Google Play.** Closed testing submission arrived on 2026-06-21. Google counts 12 testers who stay opted in for 14 days in a row before it opens production. Google received the production access application at 13:59 Vienna time on 26 December 2026. The application is under review. `data_safety_import.csv` holds the data safety form answers, 156 rows, in the format Play Console imports.
- **Store listings.** `iOSlistings` has 7 iPhone screenshots, `iPadOSlistings` 6, `MacOSlistings` 8 and `Androidlistings` 6. `MSStorelistings` has one listing CSV for each of 42 languages, plus scripts that generate them.

### Local candidate 1.7.3

The mobile paywall offers only the one-time ad removal product. Settings keeps Restore Purchases available after activation. Banners and Settings share the same Pro status. If the check fails, retry it in Settings. Desktop can still check existing local ownership and restore purchases. Leave new Mac and Windows sales disabled until the server can verify receipts, link them to the right account and handle refunds. An existing desktop receipt alone does not grant Pro on mobile.

A push to main with a changed Expo version triggers mobile builds and submission to Apple and the closed Play track. Confirm the release plan before merging.

### Local tests on 27 December 2026

The iPhone 14 Pro ran development build 42 with 1.7.3 JavaScript on the 1.7.1 native app. The existing sandbox lifetime purchase survived restart. A clean reinstall and Restore on the same device restored Pro. This leaves the signed release and second-device grant unverified.

Apple accepted the sandbox refund request at 04:25 CET. At 04:53 CET the matching transaction still had no revocation date and Apple had sent no matching refund event. Restore still granted access at the last phone check. Recheck the original transaction without submitting a duplicate refund request. If Apple revokes it, confirm that RevenueCat and the app remove access and that Restore cannot reactivate it. No live purchase or refund occurred.

The local candidate passed 248 tests plus four isolated finance tests. Mobile exports and both unsigned Mac debug builds passed. The Windows build stopped at a missing SDK header, `assert.h`. Verify the installed releases through sign-in, relaunch and household navigation. Keep new desktop sales disabled until server receipt verification, account binding and revocation work.

### Release status on 27 December 2026

| Platform | Available version | Next check |
| --- | --- | --- |
| API and web | 1.7.2 live | Confirm live Stripe fulfillment after migration. The [account deletion page](https://wohnly.app/delete-account) is public. |
| iPhone and iPad | 1.7.1 build 41 | Verify a clean restore and production grant on a second device. |
| Mac App Store | 1.6.0 build 1.6.1 | Apple is reviewing 1.7.0. Keep the processed 1.7.1 build on hold pending TestFlight verification. |
| Mac direct download | 1.7.1 installed and launched to sign-in | Verify sign-in, session persistence after reopening and household navigation on the exact installed build. Repeat on the TestFlight build. |
| Android | 1.7.1 code 40 in closed testing on First Test | Production access is under review. No public rollout has started. |
| Windows | Microsoft Store lists 1.7.1.0 x64 in Austria, Germany, the UK and the US | Verify installation and sign-in on Windows. |

The updater in direct Mac version 1.5.1 never worked. Users on that version need to download the current version manually.

- Stripe reconciliation now preserves earlier payments and refunds when a customer pays again. API revision `81462dc` is deployed. Sandbox checkout and refund replay passed. The migrated account matched the running API. Charges and payouts were enabled and the €5.99 price was active. All four historical checkout sessions expired unpaid. Live signed event delivery, cross-device activation and refund revocation remain unverified.
- The iPhone sandbox purchase unlocked Pro and survived restart. The RevenueCat test reached the API. After the transfer to the common RevenueCat owner both store connections reported valid credentials. Apple delivered sandbox and production test notifications. Production purchase delivery still needs verification.
- Google enabled AdMob serving for iOS. AdMob reported six iOS and two Android impressions over the preceding seven days without identifying the builds. AdSense still showed "Getting ready" and reported ads.txt missing despite the live seller file. Check the four public guide pages for ad delivery after approval.

## Architecture

```text
apps/mobile (Expo, React Native) --+
apps/desktop/tauri (Tauri 2, Rust) --+--> HTTPS --> apps/api (Hono) --> PostgreSQL
web export of apps/mobile ---------+            |
                                                +--> SSE stream, push, email, webhooks
```

The Tauri app wraps the web export from `apps/mobile/dist`. In development it loads `http://localhost:8081`. The clients read the API address from `expo.extra.apiUrl` in `apps/mobile/app.json`, which is `https://api.wohnly.app`.

Versions below come from the manifests and the installed lockfile on 2026-11-12.

| Part | Technology |
| --- | --- |
| API | Hono 4.13 on `@hono/node-server` 2.1, Node.js, TypeScript 6.0 |
| Database | PostgreSQL through Prisma 7.10 with `@prisma/adapter-pg`, 49 models in `schema.prisma` |
| Auth | Better Auth 1.7 with email, Google and Apple sign-in |
| Mobile and web | Expo 57, React Native 0.86, React 19.2, Expo Router 57 |
| Desktop | Tauri 2.11 with the shell, deep-link, updater and process plugins |
| Client state | TanStack Query 5 |
| Validation | Zod 4, shared between API and clients in `packages/shared` |
| i18n | i18next 26 and react-i18next 17 |
| Encryption | libsodium (`react-native-libsodium` 1.7, `libsodium-wrappers` 0.8) |
| Payments and ads | RevenueCat (`react-native-purchases` 10.4), Stripe 22, AdMob |
| Hosting | API on a VPS with PM2 and Caddy, web export on the same VPS |
| CI | GitHub Actions, EAS Build, Dependabot |

CI and EAS builds run on Node.js 24.

### Project structure

```text
apps/
  api/            Hono API
    src/routes/   one file per resource
    src/lib/      email, push, splits, rate limiting, SSE registry
    prisma/       schema.prisma
    scripts/      node:test suites
  mobile/         Expo app for iOS, Android and web
    app/          Expo Router screens
    lib/          API client, auth, crypto, widgets, OCR, payments
    i18n/         42 language files
    targets/      iOS widget extension
  desktop/        Tauri wrapper, PWA manifest, MSIX packaging
packages/shared/  Zod schemas, types and utilities
deploy/           Caddyfile, PM2 config, health check, database backup
docs/             operations runbooks, App Review notes, design notes
```

## Run it locally

You need Node.js and npm (CI and EAS use Node.js 24) and a PostgreSQL server. Native builds also need Xcode or Android Studio. Desktop builds need a Rust toolchain.

```bash
npm install
cp apps/api/.env.example apps/api/.env
```

Edit `apps/api/.env`. `DATABASE_URL`, `BETTER_AUTH_URL` (`http://localhost:3001`) and `BETTER_AUTH_SECRET` are the minimum. Google and Apple OAuth, SMTP, RevenueCat and Stripe stay empty if you do not use them.

The repository has no Prisma migrations folder, so create the tables with `db:push`.

```bash
npm run db:generate
npm run db:push
npm run dev:api
```

The API listens on port 3001 unless `PORT` is set. `npm run api:health` checks a running API.

The mobile app points at `https://api.wohnly.app` by default. To use your local API, change `expo.extra.apiUrl` in `apps/mobile/app.json` to `http://localhost:3001`, then start Expo.

```bash
npm run dev:mobile
```

Press `w` for the web app, `i` for the iOS Simulator or `a` for an Android emulator. Copy `apps/mobile/.env.example` to `apps/mobile/.env` for the RevenueCat and ad keys. In-app purchases only work with real RevenueCat keys, and `EXPO_PUBLIC_PAYWALL_PREVIEW=true` shows the paywall without them.

For the desktop app, start the web server with `npm run dev:mobile`, then run `npx tauri dev` inside `apps/desktop/tauri`.

### Checks and tests

```bash
npm run typecheck   # tsc over apps/mobile
npm run lint        # expo lint for the app, tsc for packages/shared
npm test            # node:test suites in apps/api/scripts
```

`npm test` needs the Prisma client, so run `npm run db:generate` first. Generating does not need a database, but `DATABASE_URL` must be set to any valid URL.

### Environment variables

The API reads these from `apps/api/.env`. The list is the template in `apps/api/.env.example` plus the names the code reads that the template leaves out.

| Variable | Used for |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection |
| `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET` | Auth base URL and session secret |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in and Calendar sync |
| `APPLE_CLIENT_ID`, `APPLE_CLIENT_SECRET` | Apple sign-in |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY_PATH` | Signing key that renews the Apple client secret |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM` | Outgoing email |
| `REVENUECAT_WEBHOOK_SECRET` | RevenueCat webhook |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` | Stripe Checkout and webhook for the one-time Wohnly Pro purchase |
| `APP_URL` | Web origin for Checkout redirects, defaults to https://wohnly.app |
| `ENCRYPTION_KEY` | Key for the AES-256-GCM helper |
| `WOHNLY_MIN_APP_VERSION`, `WOHNLY_CURRENT_APP_VERSION` | Minimum app version the API accepts |

### Before deploying Stripe Checkout

**Set `STRIPE_PRICE_ID` before updating an existing Stripe installation.** Earlier builds used a fixed price when the variable was missing. A missing price, API key or webhook secret now returns HTTP 503 for new checkouts. Existing signed webhooks can still reconcile earlier payments without a configured price.

1. In each Wohnly environment, match the API key to the intended Stripe account and mode. Verify the price is active, one-time, in the intended currency and amount, and attached to Wohnly Pro in that same account and mode. Check variable presence without printing credentials.
2. In live mode, deliver `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `charge.refunded` to `https://api.wohnly.app/api/webhooks/stripe`. Use that destination's signing secret. Give the sandbox a separate API, database, signing secret, price and `APP_URL`. Never send test events to production.
3. Back up the database. The API deployment runs Prisma generation and `db push` before restart. The [schema change](apps/api/prisma/sql/20261224_stripe_refund_before_checkout.sql) permits an unknown buyer on a refund received before checkout. Keep those rows on rollback.
4. In the sandbox, confirm a paid checkout grants Pro once, cancellation grants nothing, a delayed payment waits for success, and a full refund removes access unless another purchase covers it. Verify delivery responses in Stripe and access in Wohnly. A redirect or a healthy API alone proves neither.

## Deployment

Workflows under `.github/workflows` deploy on pushes to `main`. The API workflow runs on changes to `apps/api` or `packages/shared`, and the web workflow on changes to `apps/mobile` or `packages/shared`. The web workflow also builds the public home page, guides and calculators from `apps/mobile/site` with `scripts/build-site.mjs`. Mobile builds run through EAS from `deploy-mobile.yml`, and desktop builds from `deploy-desktop.yml`. `deploy/` holds the Caddyfile, the PM2 config, a health check script and the database backup scripts. The server saves a checked dump before every API deploy and every night. The Proxmox host fetches the nightly dump and keeps an encrypted copy in Google Drive, so losing the server costs at most one day.
