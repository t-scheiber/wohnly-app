import type { AccessRequestSummary } from "@/lib/api/queries";

/** Names the person too when the waiting device belongs to someone else. */
export function deviceLabel(request: AccessRequestSummary, isOwn: boolean, fallback: string): string {
  const device = request.requesterDeviceName ?? fallback;
  const person = request.requesterUserName;
  return isOwn || !person ? device : `${person} (${device})`;
}
