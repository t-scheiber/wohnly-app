import { Redirect } from "expo-router";

/**
 * Chores open inside the Lists stack so they get a title and a Back button.
 * This route stays for old links and notifications.
 */
export default function ChoresRedirect() {
  return <Redirect href={"/(app)/(lists)/chores" as any} />;
}
