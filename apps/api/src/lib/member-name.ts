export function isPlaceholderName(value: string | null | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return !normalized || normalized === "unknown";
}

/**
 * The name the app shows for a household member: their nickname in this
 * household, then their account name, then their email.
 */
export function resolveMemberDisplayName(member: {
  displayName?: string | null;
  email?: string | null;
  user?: { name?: string | null } | null;
}): string {
  if (!isPlaceholderName(member.displayName)) {
    return member.displayName!.trim();
  }
  if (!isPlaceholderName(member.user?.name)) {
    return member.user!.name!.trim();
  }
  return member.email?.trim() || "Member";
}

/** Quotes a CSV cell when it holds a comma, quote or line break. */
export function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
