import type { ActionProposal, DeviceCapabilities, JsonValue, UserApproval } from "../../shared/src/types.js";
import { evaluateProposal, type PolicyConfig, type PolicyDecision } from "../../runtime/src/policy.js";
export interface DeviceToolContext { agentId: string; ownerId: string; signal?: AbortSignal }
export type DeviceToolHandler = (args: Record<string, JsonValue>, context: DeviceToolContext) => Promise<JsonValue> | JsonValue;
export interface ToolExecutionResult {
  executed: boolean; decision: PolicyDecision; output?: JsonValue; error?: string;
}
function denied(reason: string): PolicyDecision {
  return { allowed: false, requiresApproval: false, effectiveRisk: "CRITICAL", reason };
}
function platformCapabilityAllowed(tool: string, capabilities: DeviceCapabilities): boolean {
  if ((tool.startsWith("external.call") || tool.startsWith("external.message")) && !capabilities.allow_outbound_calls) return false;
  if (tool.startsWith("voice.capture") && !capabilities.allow_microphone) return false;
  if (tool.startsWith("notifications.") && !capabilities.allow_notifications) return false;
  if (tool.startsWith("network.external") && !capabilities.allow_external_network) return false;
  return true;
}
/** Explicit registry: no implicit shell, eval or ambient host access exists. */
export class DeviceToolHost {
  private readonly handlers = new Map<string, DeviceToolHandler>();
  constructor(private readonly capabilities: DeviceCapabilities, private readonly policy: PolicyConfig) {}
  register(name: string, handler: DeviceToolHandler): void {
    if (!/^[a-z][a-z0-9_.-]{1,127}$/.test(name)) throw new Error("Invalid device tool name");
    if (!this.capabilities.tools.has(name)) throw new Error("Tool is not enabled by device capabilities");
    if (this.handlers.has(name)) throw new Error("Device tool is already registered");
    this.handlers.set(name, handler);
  }
  listTools(): string[] { return [...this.handlers.keys()].sort(); }
  async execute(proposal: ActionProposal, context: DeviceToolContext, approval?: UserApproval): Promise<ToolExecutionResult> {
    if (!context.agentId || context.agentId !== proposal.agent_id) {
      return { executed: false, decision: denied("Execution context does not belong to the Agent that proposed this action.") };
    }
    if (!context.ownerId.trim()) {
      return { executed: false, decision: denied("An owner identity is required for device actions.") };
    }
    if (context.signal?.aborted) {
      return { executed: false, decision: denied("Action was cancelled before execution.") };
    }
    if (!platformCapabilityAllowed(proposal.tool, this.capabilities)) {
      return {
        executed: false,
        decision: denied("Required device permission is disabled by the participant."),
      };
    }
    const decision = evaluateProposal(proposal, this.capabilities, this.policy, approval);
    if (!decision.allowed) return { executed: false, decision };
    const handler = this.handlers.get(proposal.tool);
    if (!handler) return {
      executed: false,
      decision: { ...decision, allowed: false, reason: "Tool has not been registered by the host." },
    };
    try {
      const output = await handler(proposal.arguments, context);
      return { executed: true, decision, output };
    } catch (error) {
      return { executed: false, decision, error: error instanceof Error ? error.message : "Device tool failed" };
    }
  }
}
