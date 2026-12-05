import { Redirect } from "expo-router";

/**
 * Old route kept for links from earlier versions. Subscriptions live in the
 * Finances tab, which has adding, editing and splitting them.
 */
export default function SubscriptionsRedirect() {
  return <Redirect href={"/(app)/(finances)?tab=subscriptions" as any} />;
}
