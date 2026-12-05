import { Redirect } from "expo-router";

/**
 * Old route kept for links from earlier versions. Expenses live in the
 * Finances tab, which has adding, splitting, attachments and settle-up.
 */
export default function ExpensesRedirect() {
  return <Redirect href="/(app)/(finances)" />;
}
