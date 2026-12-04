import type { ActionProposal, DeviceCapabilities, RiskLevel, UserApproval } from "../../shared/src/types.js";
export interface PolicyConfig {
  autoApproveLowRisk: boolean; autoApproveMediumRisk: boolean;
  approvalMaxAgeMs: number; disabledTools: string[];
}
export interface PolicyDecision {
  allowed: boolean; requiresApproval: boolean; reason: string; effectiveRisk: RiskLevel;
}
export const DEFAULT_POLICY_CONFIG: PolicyConfig = {
  autoApproveLowRisk: true, autoApproveMediumRisk: false,
  approvalMaxAgeMs: 120_000, disabledTools: [],
};
const protectedPrefixes = [
  "wallet.", "identity.", "permissions.", "keys.", "shell.", "phone.", "filesystem.delete",
  "device.erase", "network.sign", "external.call", "external.message", "private.export",
];
function effectiveRisk(proposal: ActionProposal): RiskLevel {
  if (protectedPrefixes.some((prefix) => proposal.tool.startsWith(prefix))) return "CRITICAL";
  if (proposal.tool.startsWith("filesystem.write") || proposal.tool.startsWith("browser.submit")) return "HIGH";
  return proposal.risk;
}
export function evaluateProposal(
  proposal: ActionProposal, capabilities: DeviceCapabilities,
  config: PolicyConfig, approval?: UserApproval, now = Date.now(),
): PolicyDecision {
  const risk = effectiveRisk(proposal);
  if (proposal.expires_at_ms <= now) return { allowed: false, requiresApproval: false, reason: "Proposal has expired.", effectiveRisk: risk };
  if (!capabilities.tools.has(proposal.tool)) return { allowed: false, requiresApproval: false, reason: "Tool is not installed or enabled on this device.", effectiveRisk: risk };
  if (config.disabledTools.includes(proposal.tool)) return { allowed: false, requiresApproval: false, reason: "Tool is disabled by owner policy.", effectiveRisk: risk };
  if (proposal.confidence < 0 || proposal.confidence > 1) return { allowed: false, requiresApproval: false, reason: "Proposal confidence is invalid.", effectiveRisk: risk };
  if ((proposal.estimated_compute_units ?? 0) > capabilities.max_compute_units) {
    return { allowed: false, requiresApproval: false, reason: "Task exceeds the device compute budget.", effectiveRisk: risk };
  }
  if ((proposal.estimated_storage_bytes ?? 0) > capabilities.max_storage_bytes) {
    return { allowed: false, requiresApproval: false, reason: "Task exceeds the device storage budget.", effectiveRisk: risk };
  }
  const needsApproval = risk === "HIGH" || risk === "CRITICAL"
    || (risk === "MEDIUM" && !config.autoApproveMediumRisk)
    || (risk === "LOW" && !config.autoApproveLowRisk);
  if (!needsApproval) return { allowed: true, requiresApproval: false, reason: "Explicit device policy permits this low-risk tool.", effectiveRisk: risk };
  const approved = approval?.approved === true
    && approval.approver === "OWNER"
    && approval.proposal_id === proposal.proposal_id
    && approval.approved_at_ms <= now
    && now - approval.approved_at_ms <= config.approvalMaxAgeMs;
  if (!approved) return { allowed: false, requiresApproval: true, reason: "Fresh owner approval is required for this action.", effectiveRisk: risk };
  return { allowed: true, requiresApproval: true, reason: "Fresh owner approval matches this proposal.", effectiveRisk: risk };
}
