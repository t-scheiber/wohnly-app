/**
 * View state for a household deletion request (apps/api/src/routes/deletion.ts).
 * The API keeps a request open until it is completed or cancelled and does not
 * filter expired ones, so expiry is decided here from expiresAt.
 */

export type DeletionApprovalDto = {
  memberId: string;
  approved: boolean;
  member?: { id: string; userId: string; displayName?: string | null } | null;
};

export type DeletionRequestDto = {
  id: string;
  householdId: string;
  requestedBy: string; // userId of the member who asked
  createdAt: string;
  expiresAt: string;
  approvals: DeletionApprovalDto[];
  totalMembers: number;
  approvalCount: number;
  rejectionCount: number;
  pendingCount: number;
};

export type DeletionView =
  | { kind: "none" }
  | { kind: "expired"; request: DeletionRequestDto }
  | { kind: "needsMyVote"; request: DeletionRequestDto }
  | {
      kind: "waitingOnOthers";
      request: DeletionRequestDto;
      isRequester: boolean;
      approved: number;
      total: number;
    };

export function deletionView(
  request: DeletionRequestDto | null | undefined,
  me: { memberId: string | undefined; userId: string | undefined },
  now: Date = new Date(),
): DeletionView {
  if (!request) return { kind: "none" };
  if (new Date(request.expiresAt).getTime() <= now.getTime()) {
    return { kind: "expired", request };
  }
  const isRequester = !!me.userId && request.requestedBy === me.userId;
  const myVote = request.approvals.find(
    (a) => a.memberId === me.memberId || (!!me.userId && a.member?.userId === me.userId),
  );
  if (!myVote && !isRequester) return { kind: "needsMyVote", request };
  return {
    kind: "waitingOnOthers",
    request,
    isRequester,
    approved: request.approvalCount,
    total: request.totalMembers,
  };
}

export type MemberVote = "approved" | "rejected" | "waiting";

export function memberVote(
  request: DeletionRequestDto,
  memberId: string,
): MemberVote {
  const vote = request.approvals.find((a) => a.memberId === memberId);
  if (!vote) return "waiting";
  return vote.approved ? "approved" : "rejected";
}

/** The vote that finishes the request deletes the household right away. */
export function isFinalApproval(request: DeletionRequestDto): boolean {
  return request.approvalCount + 1 >= request.totalMembers;
}
