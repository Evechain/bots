import { blake3Hex, canonicalJsonBytes } from "../../shared/src/canonical.js";
import type { ActionProposal, DeviceCapabilities, RiskLevel, UserApproval } from "../../shared/src/types.js";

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
export const DEFAULT_POLICY_CONFIG: PolicyConfig = {
  autoApproveLowRisk: false,
  autoApproveMediumRisk: false,
  approvalMaxAgeMs: 120_000,
  disabledTools: [],
};
const risks: readonly RiskLevel[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const protectedPrefixes = [
  "wallet.", "identity.", "permissions.", "keys.", "shell.", "phone.", "filesystem.delete",
  "device.erase", "network.sign", "external.call", "external.message", "private.export",
];
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function deny(reason: string, effectiveRisk: RiskLevel = "CRITICAL"): PolicyDecision {
  return { allowed: false, requiresApproval: false, reason, effectiveRisk };
}
function isRisk(value: unknown): value is RiskLevel {
  return typeof value === "string" && risks.includes(value as RiskLevel);
}

/** Stable digest over every field the owner is shown and approves. */
export function actionProposalHash(proposal: ActionProposal): string {
  return blake3Hex(canonicalJsonBytes({
    proposal_id: proposal.proposal_id,
    agent_id: proposal.agent_id,
    tool: proposal.tool,
    resource_scope: proposal.resource_scope,
    arguments: proposal.arguments,
    risk: proposal.risk,
    reason: proposal.reason,
    confidence: proposal.confidence,
    expires_at_ms: proposal.expires_at_ms,
    ...(proposal.estimated_compute_units === undefined ? {} : { estimated_compute_units: proposal.estimated_compute_units }),
    ...(proposal.estimated_storage_bytes === undefined ? {} : { estimated_storage_bytes: proposal.estimated_storage_bytes }),
    ...(proposal.requires_network_signature === undefined ? {} : { requires_network_signature: proposal.requires_network_signature }),
  }));
}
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
  if (!isRecord(proposal)) return deny("Action proposal is malformed.");
  if (typeof proposal.proposal_id !== "string" || !proposal.proposal_id.trim()
    || typeof proposal.agent_id !== "string" || !proposal.agent_id.trim()
    || typeof proposal.tool !== "string" || !/^[a-z][a-z0-9_.-]{1,127}$/.test(proposal.tool)
    || typeof proposal.resource_scope !== "string" || !proposal.resource_scope.trim()
    || proposal.resource_scope.length > 512
    || typeof proposal.reason !== "string" || !proposal.reason.trim()
    || proposal.reason.length > 2000
    || !isRecord(proposal.arguments)) {
    return deny("Action proposal is missing required fields or contains invalid values.");
  }
  if (!isRisk(proposal.risk)) return deny("Unknown action risk level; refusing to execute.");
  if (typeof config.autoApproveLowRisk !== "boolean"
    || typeof config.autoApproveMediumRisk !== "boolean") {
    return deny("Device approval policy flags are invalid.");
  }
  let proposalHash: string;
  try {
    // Validate the complete argument tree even when policy would auto-approve this risk level.
    proposalHash = actionProposalHash(proposal);
  } catch {
    return deny("Action proposal cannot be safely canonicalized.");
  }
  const risk = effectiveRisk(proposal);
  if (!Number.isFinite(now) || !Number.isFinite(proposal.expires_at_ms)
    || proposal.expires_at_ms <= now) {
    return deny("Proposal has expired or contains an invalid expiry.", risk);
  }
  if (!Number.isFinite(proposal.confidence) || proposal.confidence < 0 || proposal.confidence > 1) {
    return deny("Proposal confidence is invalid.", risk);
  }
  const compute = proposal.estimated_compute_units ?? 0;
  const storage = proposal.estimated_storage_bytes ?? 0;
  if (!Number.isSafeInteger(compute) || compute < 0
    || !Number.isSafeInteger(storage) || storage < 0) {
    return deny("Proposal resource estimates are invalid.", risk);
  }
  if (!Number.isFinite(capabilities.max_compute_units) || capabilities.max_compute_units < 0
    || !Number.isSafeInteger(capabilities.max_storage_bytes) || capabilities.max_storage_bytes < 0) {
    return deny("Device resource limits are invalid.", risk);
  }
  if (!Number.isFinite(config.approvalMaxAgeMs) || config.approvalMaxAgeMs < 0
    || !Array.isArray(config.disabledTools)) {
    return deny("Device policy configuration is invalid.", risk);
  }
  if (!capabilities.tools.has(proposal.tool)) return deny("Tool is not installed or enabled on this device.", risk);
  if (config.disabledTools.includes(proposal.tool)) return deny("Tool is disabled by owner policy.", risk);
  if (compute > capabilities.max_compute_units) return deny("Task exceeds the device compute budget.", risk);
  if (storage > capabilities.max_storage_bytes) return deny("Task exceeds the device storage budget.", risk);

  const needsApproval = risk === "HIGH" || risk === "CRITICAL"
    || (risk === "MEDIUM" && !config.autoApproveMediumRisk)
    || (risk === "LOW" && !config.autoApproveLowRisk);
  if (!needsApproval) {
    return { allowed: true, requiresApproval: false, reason: "Explicit device policy permits this low-risk tool.", effectiveRisk: risk };
  }

  const approved = approval?.approved === true
    && approval.approver === "OWNER"
    && approval.proposal_id === proposal.proposal_id
    && approval.proposal_hash === proposalHash
    && Number.isFinite(approval.approved_at_ms)
    && approval.approved_at_ms <= now
    && now - approval.approved_at_ms <= config.approvalMaxAgeMs;
  if (!approved) {
    return { allowed: false, requiresApproval: true, reason: "Fresh owner approval bound to the exact proposal is required.", effectiveRisk: risk };
  }
  return { allowed: true, requiresApproval: true, reason: "Fresh owner approval matches this exact proposal.", effectiveRisk: risk };
}
