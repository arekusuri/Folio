export class ApprovalChallengeStore {
  constructor({ ttlMs = 5 * 60 * 1000, now = Date.now, createId = () => crypto.randomUUID() } = {}) {
    this.ttlMs = ttlMs;
    this.now = now;
    this.createId = createId;
    this.challenges = new Map();
  }

  create(data) {
    this.prune();
    const challengeId = this.createId();
    const expiresAt = this.now() + this.ttlMs;
    this.challenges.set(challengeId, { ...data, challengeId, expiresAt });
    return { challengeId, expiresAt };
  }

  take(challengeId, { taskId, workspaceKey, kind } = {}) {
    this.prune();
    const challenge = this.challenges.get(challengeId);
    if (!challenge) throw new Error("Approval challenge is missing, expired, or already used.");
    this.challenges.delete(challengeId);
    if (challenge.taskId !== taskId) throw new Error("Approval challenge belongs to a different task.");
    if (challenge.workspaceKey !== workspaceKey) throw new Error("Approval challenge belongs to a different workspace.");
    if (kind && challenge.kind !== kind) throw new Error("Approval challenge kind does not match.");
    return challenge;
  }

  deleteForTask(taskId) {
    for (const [challengeId, challenge] of this.challenges) {
      if (challenge.taskId === taskId) this.challenges.delete(challengeId);
    }
  }

  prune() {
    const now = this.now();
    for (const [challengeId, challenge] of this.challenges) {
      if (challenge.expiresAt <= now) this.challenges.delete(challengeId);
    }
  }
}

export function isAllowedApprovalDecision(kind, decision) {
  if (kind === "sensitive_text") return ["full", "masked", "deny"].includes(decision);
  if (kind === "attach_file") return ["attach", "deny"].includes(decision);
  return false;
}
