import type {
  ActionProposal, DeviceCapabilities, RiskLevel, UserApproval,
} from "../../shared/src/types.js";

export interface PolicyConfig {
  autoApproveLowRisk: boolean;
  autoApproveMediumRisk: boolean;
  approvalMaxAgeMs: number;
  disabledTools: string[];
}

export interface PolicyDecision {
  allowed: boolean;
  requiresApproval: boolean;
  reason: string;
  effectiveRisk: RiskLevel;
}

const riskRank: Record<RiskLevel, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };
const protectedPrefixes = [
  "wallet.", "identity.", "permissions.", "keys.", "shell.", "filesystem.delete",
  "device.erase", "network.sign", "external.call", "external.message", "private.export",
];

function effectiveRisk(proposal: ActionProposal): RiskLevel {
  if (protectedPrefixes.some((prefix) => proposal.tool.startsWith(prefix))) return "CRITICAL";
  if (proposal.tool.startsWith("filesystem.write") || proposal.tool.startsWith("browser.submit")) return "HIGH";
  return proposal.risk;
}

export function evaluateProposal(
  proposal: ActionProposal,
  capabilities: DeviceCapabilities,
  config: PolicyConfig,
  approval?: UserApproval,
  now = Date.now(),
): PolicyDecision {
  const risk = effectiveRisk(proposal);
  if (proposal.expires_at_ms <= now) {
    return { allowed: false, requiresApproval: false, reason: "Proposal has expired.", effectiveRisk: risk };
  }
  if (!capabilities.tools.has(proposal.tool)) {
    return { allowed: false, requiresApproval: false, reason: "Tool is not installed or enabled on this device.", effectiveRisk: risk };
  }
  if (config.disabledTools.includes(proposal.tool)) {
    return { allowed: false, requiresApproval: false, reason: "Tool is disabled by owner policy.", effectiveRisk: risk };
  }
  if (proposal.confidence < 0 || proposal.confidence > 1) {
    return { allowed: false, requiresApproval: false, reason: "Proposal confidence is invalid.", effectiveRisk: risk };
  }

  const needsApproval = risk === "HIGH" || risk === "CRITICAL"
    || (risk === "MEDIUM" && !config.autoApproveMediumRisk)
    || (risk === "LOW" && !config.autoApproveLowRisk);
  if (!needsApproval) {
    return { allowed: true, requiresApproval: false, reason: "Explicit device policy permits this low-risk tool.", effectiveRisk: risk };
  }
  const approvalValid = approval?.approved === true
    && approval.approver === "OWNER"
    && approval.proposal_id === proposal.proposal_id
    && approval.approved_at_ms <= now
    && now - approval.approved_at_ms <= config.approvalMaxAgeMs;
  if (!approvalValid) {
    return {
      allowed: false, requiresApproval: true,
      reason: "Fresh owner approval is required for this action.",
      effectiveRisk: risk,
    };
  }
  return {
    allowed: true, requiresApproval: true,
    reason: "Fresh owner approval matches this proposal.",
    effectiveRisk: risk,
  };
}
