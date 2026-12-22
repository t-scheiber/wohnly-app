# Microsoft Store update

The Windows package is uploaded by hand in Partner Center. There is no API
credential for it in CI.

1. Download the `windows-msix` artifact from the "Deploy Desktop" run of the
   release commit.
2. Open https://partner.microsoft.com/dashboard/products/9P5JTRSRMJPB/overview
   and start an update.
3. Under Packages, upload the new `.msix` and remove the older one.
4. Under Store listings, paste the text below into "What's new in this version"
   for English.
5. Submit for certification.

## What's new, 1.7.0

- Send feedback from the More tab. The app version and system are filled in for you, and you can delete them.
- Signing in on a second device now offers to link it with a code. Before, that device couldn't save anything.
- Lost a device? Remove it under Access & security. It can't open your household again until someone approves it with a new code.
- Date fields open a calendar, and every list row has an edit button.
- Settle Up asks before it records a payment.
- Refunds, bottle deposits and bill splits are now translated into all 42 languages, and dates follow your language.
- When something can't be saved, Wohnly says so and keeps what you typed.

Fixes: balances convert expenses in other currencies, editing an old expense no longer changes who shares it, bills due on the 31st stay on the 31st, chores every two weeks keep their rhythm when done a day late, buttons are easier to read in dark mode, and Wohnly Pro opens right away.
