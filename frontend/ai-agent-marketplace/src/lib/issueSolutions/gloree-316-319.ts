export const ISSUE_IDS = Object.freeze(["316", "317", "318", "319"]);

export const IMPLEMENTED_BEHAVIORS = Object.freeze(["reference agent flow","event alerting","status checks","Docker development stack"]);

export type IssueInput = Record<string, unknown>;

export function applyIssueBoundaries(input: IssueInput): IssueInput {
  const result = { ...input };
  for (const key of ["page", "limit", "attempts"]) {
    const value = result[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      result[key] = Math.max(0, Math.min(Math.trunc(value), key === "limit" ? 100 : 10));
    }
  }
  return result;
}

export function issueScope(): readonly string[] {
  return ISSUE_IDS;
}

