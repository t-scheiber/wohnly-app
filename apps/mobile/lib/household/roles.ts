/**
 * Role rules mirrored from PATCH /api/members/:id/role: only an OWNER may
 * change roles, roles are OWNER or MEMBER, and the last owner can't demote
 * themselves. The app only offers changes for other members, so an owner
 * acting on someone else can never remove the last owner.
 */

export type HouseholdRole = "OWNER" | "MEMBER";

export type RoleMember = {
  id: string;
  role: string;
  isCurrentUser?: boolean;
};

export function normaliseRole(role: string | null | undefined): HouseholdRole {
  return role === "OWNER" ? "OWNER" : "MEMBER";
}

export function canChangeRole(
  viewer: RoleMember | undefined,
  target: RoleMember,
): boolean {
  if (!viewer || normaliseRole(viewer.role) !== "OWNER") return false;
  if (target.isCurrentUser || target.id === viewer.id) return false;
  return true;
}

/** True when this change would leave the household without an owner. */
export function wouldRemoveLastOwner(
  members: RoleMember[],
  targetId: string,
  nextRole: HouseholdRole,
): boolean {
  if (nextRole === "OWNER") return false;
  const target = members.find((m) => m.id === targetId);
  if (!target || normaliseRole(target.role) !== "OWNER") return false;
  const owners = members.filter((m) => normaliseRole(m.role) === "OWNER");
  return owners.length <= 1;
}
