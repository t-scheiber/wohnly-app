import { View, Text, ScrollView, Platform, useWindowDimensions } from "react-native";
import { Stack, Link } from "expo-router";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { TITLE_MAX_FONT_SCALE } from "@/constants/typography";

const EFFECTIVE_DATE = "2026-12-31";
const CONTACT_EMAIL = "privacy@wohnly.app";

function Section({ title, children, colors }: { title: string; children: React.ReactNode; colors: typeof Colors.light }) {
  return (
    <View style={{ marginBottom: 24 }}>
      <Text accessibilityRole="header" style={{ fontSize: 18, fontWeight: "700", color: colors.text, marginBottom: 8 }}>{title}</Text>
      {children}
    </View>
  );
}

function Paragraph({ children, colors }: { children: React.ReactNode; colors: typeof Colors.light }) {
  return (
    <Text style={{ fontSize: 15, lineHeight: 24, color: colors.textSecondary, marginBottom: 8 }}>
      {children}
    </Text>
  );
}

function Bullet({ children, colors }: { children: string; colors: typeof Colors.light }) {
  return (
    <View style={{ flexDirection: "row", paddingLeft: 12, marginBottom: 4 }}>
      <Text style={{ fontSize: 15, color: colors.textSecondary, marginRight: 8 }}>{"\u2022"}</Text>
      <Text style={{ fontSize: 15, lineHeight: 24, color: colors.textSecondary, flex: 1 }}>{children}</Text>
    </View>
  );
}

export default function PrivacyPolicyScreen() {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { width } = useWindowDimensions();
  const isWide = Platform.OS === "web" && width > 720;

  return (
    <>
      <Stack.Screen options={{ title: "Privacy Policy", headerShown: Platform.OS !== "web" }} />
      <ScrollView keyboardShouldPersistTaps="handled"
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{
          padding: 24,
          maxWidth: 720,
          width: "100%",
          alignSelf: "center",
          ...(isWide ? { paddingVertical: 48 } : {}),
        }}
      >
        {Platform.OS === "web" && (
          <Link href="/" style={{ color: colors.primary, fontSize: 15, marginBottom: 24 }}>
            &larr; Back to Wohnly
          </Link>
        )}

        <Text accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE} style={{ fontSize: 28, fontWeight: "800", color: colors.text, marginBottom: 4 }}>
          Privacy Policy
        </Text>
        <Text style={{ fontSize: 14, color: colors.textSecondary, marginBottom: 32 }}>
          Effective date: {EFFECTIVE_DATE}
        </Text>

        <Paragraph colors={colors}>
          Wohnly (&ldquo;we&rdquo;, &ldquo;us&rdquo;, or &ldquo;our&rdquo;) is a household management application that helps
          roommates and families coordinate shared expenses, chores, events, and tasks.
          This Privacy Policy explains how we collect, use, and protect your personal
          information when you use the Wohnly mobile app and website (collectively, the &ldquo;Service&rdquo;).
        </Paragraph>

        <Section title="1. Information We Collect" colors={colors}>
          <Text style={{ fontSize: 16, fontWeight: "600", color: colors.text, marginBottom: 6, marginTop: 8 }}>
            Account Information
          </Text>
          <Bullet colors={colors}>Name and email address</Bullet>
          <Bullet colors={colors}>Profile picture (optional)</Bullet>
          <Bullet colors={colors}>Language and theme preferences</Bullet>
          <Bullet colors={colors}>Sign-in data from Google or Apple: your account ID with that service and the sign-in tokens it gives us. Wohnly has no passwords, so we never receive or store one.</Bullet>

          <Text style={{ fontSize: 16, fontWeight: "600", color: colors.text, marginBottom: 6, marginTop: 16 }}>
            Household Data
          </Text>
          <Bullet colors={colors}>Household name and membership information</Bullet>
          <Bullet colors={colors}>Todos, shopping lists, and chore assignments</Bullet>
          <Bullet colors={colors}>Shared expenses, subscription tracking, and balance calculations</Bullet>
          <Bullet colors={colors}>Calendar events (titles, dates, locations, attendees)</Bullet>

          <Text style={{ fontSize: 16, fontWeight: "600", color: colors.text, marginBottom: 6, marginTop: 16 }}>
            Device & Technical Data
          </Text>
          <Bullet colors={colors}>Device identifiers and push notification tokens</Bullet>
          <Bullet colors={colors}>IP address and user agent (stored with sessions for security)</Bullet>
          <Bullet colors={colors}>Platform information (iOS, Android, macOS, Windows, or web)</Bullet>
        </Section>

        <Section title="2. How We Use Your Information" colors={colors}>
          <Paragraph colors={colors}>We use your information to:</Paragraph>
          <Bullet colors={colors}>Provide and operate the Service (syncing household data across members)</Bullet>
          <Bullet colors={colors}>Authenticate your identity and secure your account</Bullet>
          <Bullet colors={colors}>Send push notifications for chore reminders, expense alerts, and event updates</Bullet>
          <Bullet colors={colors}>Calculate and display expense balances between household members</Bullet>
          <Bullet colors={colors}>Show events from your device calendar next to the household calendar (when you grant permission)</Bullet>
          <Bullet colors={colors}>Process the one-time Wohnly Pro purchase and manage your Wohnly Pro status</Bullet>
        </Section>

        <Section title="3. Data Sharing" colors={colors}>
          <Paragraph colors={colors}>
            Your household data is shared with other members of your household. This is
            core to how Wohnly works. Outside of your household, we do not sell, rent, or
            share your personal data with third parties, except:
          </Paragraph>
          <Bullet colors={colors}>On iPhone, iPad and Android, RevenueCat receives your Wohnly user ID to check whether you have Pro and to handle purchases and restores.</Bullet>
          <Bullet colors={colors}>Apple, Google and Microsoft process purchases made through their respective app stores.</Bullet>
          <Bullet colors={colors}>For Microsoft Store purchases and restores, we send Microsoft a pseudonymous account identifier. We store the purchase identifier and an encrypted Store key to check ownership, apply refunds and share Pro across your devices.</Bullet>
          <Bullet colors={colors}>When you start checkout on the web, we send Stripe your Wohnly user ID and email address so it can process your payment and we can match it to your account.</Bullet>
          <Bullet colors={colors}>Expo (Push Notifications): delivers push notifications to your device using your device token</Bullet>
          <Bullet colors={colors}>
            On the free plan, Wohnly requests only non-personalized ads from Google AdMob.
            Google may use your IP address to estimate your general location. It may also use
            device identifiers, ad views, interactions and diagnostic data to deliver and measure
            ads, prevent fraud and improve performance. Wohnly Pro has no ads.
          </Bullet>
          <Bullet colors={colors}>
            On iPhone and iPad, Wohnly requests a Google ad only if you consent to device storage
            and Google as an advertising partner and allow tracking in iOS. With your permission,
            Google may use your device identifier to measure ads across other companies&apos; apps
            and websites. If either permission is missing or you withdraw it, Wohnly hides Google ads.
            You can change tracking permission in the Settings app under Privacy &amp; Security,
            then Tracking.
          </Bullet>
          <Bullet colors={colors}>
            On Android, Wohnly can request Google ads without a consent form if Google confirms that
            consent is not required. Where Google offers a choice, you can change or withdraw
            it on either platform in Wohnly under Settings, Privacy, Ad privacy choices.
          </Bullet>
          <Bullet colors={colors}>
            When Google ads are unavailable or you decline permission, the free mobile app
            may show a link to Mietfaden labelled as an advertisement. The link is included
            in the app and opens the Mietfaden website only when you tap it.
          </Bullet>
          <Bullet colors={colors}>Google ads are off on our public guides. Google provides the consent form. To decide whether to show a promotion, we check your session and billing records while the guide is open. Only a confirmed free account can see a link to Mietfaden, a tool for checking rent changes in Austria. The link opens only when you follow it. We store a yes or no flag on your account until account deletion. Only a new web sign-up can turn it on. Signing in to an app or starting checkout turns it off permanently, even if you cancel. The guide gets no account details. These checks do not send your identity or billing records to Google or Mietfaden.</Bullet>
          <Bullet colors={colors}>When required by law or to protect the safety of our users</Bullet>
        </Section>

        <Section title="4. Data Security" colors={colors}>
          <Paragraph colors={colors}>
            We take the security of your data seriously. All communication between the app
            and our servers uses HTTPS/TLS encryption. You sign in with Google or Apple, so
            Wohnly never handles a password. Session tokens are used for authentication and
            expire automatically.
          </Paragraph>
          <Paragraph colors={colors}>
            What you add to your household, like item names, titles, notes, recipes and
            receipt photos, is end-to-end encrypted (E2EE) on your device before it is sent,
            using X25519 key exchange and sealed cryptographic envelopes. Our servers cannot
            read it. Amounts, dates, categories and the names of households and members are
            not end-to-end encrypted, so the server can work out balances and sort by date.
          </Paragraph>
          <Paragraph colors={colors}>
            New devices are approved by another of your own devices using a 6-digit code that
            you compare between screens. New household members are approved by a household
            owner (also with a 6-digit code), unless they sign in with a pre-authorised email
            from the invitation, in which case they join immediately. When a member leaves
            or a device is removed, our servers delete the copies of the household&apos;s
            encryption key that were stored for those devices, and a member who left can no
            longer load the household&apos;s data. The encryption key itself is not replaced, so
            someone who copied it from a device beforehand could still open content that is
            encrypted with it. Content they already viewed on their device cannot be
            revoked. That&apos;s a limit of end-to-end encryption, not a choice we made.
          </Paragraph>
        </Section>

        <Section title="5. Calendar & Device Permissions" colors={colors}>
          <Paragraph colors={colors}>
            Wohnly asks for access to your device calendar only when you choose to show your
            own calendars next to the household calendar. This permission is optional. Wohnly
            only reads events from the calendars you select and never changes or adds events.
            Those events stay on your device and are not sent to our servers.
          </Paragraph>
        </Section>

        <Section title="6. Data Retention" colors={colors}>
          <Paragraph colors={colors}>
            We keep your account data while your account is active. When you leave a household,
            we delete your membership. When you delete your account, we remove your account
            and notification logs from the active database. Shared records such as expenses may
            remain for other household members without your account attached.
          </Paragraph>
          <Paragraph colors={colors}>
            To check push notification delivery, we record your account ID, the notification
            type, the time and the delivery result. New log entries omit the message title and
            text. An hourly cleanup removes entries older than 30 days. Older copies may remain
            in database backups until we replace those backups.
          </Paragraph>
        </Section>

        <Section title="7. Your Rights" colors={colors}>
          <Paragraph colors={colors}>You have the right to:</Paragraph>
          <Bullet colors={colors}>Access the personal data we hold about you</Bullet>
          <Bullet colors={colors}>Correct inaccurate personal data</Bullet>
          <Bullet colors={colors}>Request deletion of your account and personal data</Bullet>
          <Bullet colors={colors}>Export your data in a portable format</Bullet>
          <Bullet colors={colors}>Withdraw consent for optional data processing (e.g. push notifications, calendar sync)</Bullet>
          <Paragraph colors={colors}>
            If you are located in the European Economic Area (EEA), you have additional rights
            under the General Data Protection Regulation (GDPR), including the right to lodge a
            complaint with your local data protection authority.
          </Paragraph>
        </Section>

        <Section title="8. Children's Privacy" colors={colors}>
          <Paragraph colors={colors}>
            Wohnly is not directed at children under the age of 16. We do not knowingly collect
            personal information from children. If you believe a child has provided us with
            personal data, please contact us and we will promptly delete it.
          </Paragraph>
        </Section>

        <Section title="9. Changes to This Policy" colors={colors}>
          <Paragraph colors={colors}>
            We may update this Privacy Policy from time to time. We will notify you of
            significant changes through the app or by email. Continued use of the Service
            after changes constitutes acceptance of the updated policy.
          </Paragraph>
        </Section>

        <Section title="10. Contact Us" colors={colors}>
          <Paragraph colors={colors}>
            If you have questions about this Privacy Policy or your personal data, contact us at:{"\n"}
            {CONTACT_EMAIL}
          </Paragraph>
        </Section>

        <View style={{ height: 48 }} />
      </ScrollView>
    </>
  );
}
