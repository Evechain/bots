import { createId } from "../../shared/src/canonical.js";
import type { ActionProposal, AgentV2, JsonValue, RiskLevel } from "../../shared/src/types.js";
import type { ModelMessage, ModelProvider } from "./provider.js";
import { buildAgentMessages, type AdaptationContext } from "./adaptation.js";

export interface ParsedActionPlan {
  summary: string;
  proposals: ActionProposal[];
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function asJsonValue(value: unknown, depth = 0): JsonValue {
  if (depth > 8) throw new Error("Action arguments exceed maximum nesting depth");
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) {
    if (value.length > 128) throw new Error("Action argument array is too large");
    return value.map((item) => asJsonValue(item, depth + 1));
  }
  if (isRecord(value)) {
    const entries = Object.entries(value);
    if (entries.length > 128) throw new Error("Action argument object is too large");
    const output: Record<string, JsonValue> = {};
    for (const [key, item] of entries) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        throw new Error("Unsafe property name in model action arguments");
      }
      output[key] = asJsonValue(item, depth + 1);
    }
    return output;
  }
  throw new Error("Model proposed a non-JSON action argument");
}
const risks: RiskLevel[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

export function actionPlanInstruction(enabledTools: string[]): ModelMessage {
  return {
    role: "system",
    content: [
      "Return only one valid JSON object. Do not include markdown or source code.",
      "Schema: {\"summary\":\"brief explanation\",\"proposals\":[{\"tool\":\"exact enabled tool name\",\"resource_scope\":\"specific target\",\"arguments\":{},\"risk\":\"LOW|MEDIUM|HIGH|CRITICAL\",\"reason\":\"why this action is needed\",\"confidence\":0.0,\"estimated_compute_units\":1,\"estimated_storage_bytes\":0}]}",
      "Only propose tools present in this allowlist: " + JSON.stringify(enabledTools),
      "Do not invent tools, permissions, credentials, public keys, wallet authority or device capabilities.",
      "Do not put private keys, passwords or model API credentials in arguments.",
      "Never split a sensitive action into smaller actions to bypass approval.",
    ].join("\n"),
  };
}

export function parseActionPlan(
  content: string,
  agentId: string,
  enabledTools: string[],
  now = Date.now(),
): ParsedActionPlan {
  if (content.length > 64_000) throw new Error("Model action plan exceeds 64 KB");
  const parsed: unknown = JSON.parse(content);
  if (!isRecord(parsed)) throw new Error("Model action plan must be a JSON object");
  const summary = typeof parsed.summary === "string" ? parsed.summary.slice(0, 2000) : "";
  if (!Array.isArray(parsed.proposals) || parsed.proposals.length > 8) {
    throw new Error("Model action plan must contain at most eight proposals");
  }
  const allowed = new Set(enabledTools);
  const proposals: ActionProposal[] = [];
  for (const candidate of parsed.proposals) {
    if (!isRecord(candidate)) throw new Error("Each model proposal must be an object");
    const tool = candidate.tool;
    const scope = candidate.resource_scope;
    const reason = candidate.reason;
    const confidence = candidate.confidence;
    const risk = candidate.risk;
    if (typeof tool !== "string" || !allowed.has(tool)) {
      throw new Error("Model proposed a tool that is not enabled by this device");
    }
    if (typeof scope !== "string" || scope.length === 0 || scope.length > 512) {
      throw new Error("Model proposal must name an exact resource scope");
    }
    if (typeof reason !== "string" || reason.length === 0 || reason.length > 2000) {
      throw new Error("Model proposal must explain its purpose");
    }
    if (typeof confidence !== "number" || confidence < 0 || confidence > 1) {
      throw new Error("Model proposal confidence is invalid");
    }
    if (typeof risk !== "string" || !risks.includes(risk as RiskLevel)) {
      throw new Error("Model proposal risk must use a known risk level");
    }
    const args = asJsonValue(candidate.arguments ?? {});
    if (!isRecord(args)) throw new Error("Model proposal arguments must be a JSON object");
    const compute = candidate.estimated_compute_units ?? 1;
    const storage = candidate.estimated_storage_bytes ?? 0;
    if (!Number.isSafeInteger(compute) || (compute as number) < 0
      || !Number.isSafeInteger(storage) || (storage as number) < 0) {
      throw new Error("Model proposal device resource estimates are invalid");
    }
    proposals.push({
      proposal_id: createId("prp"),
      agent_id: agentId, tool, resource_scope: scope,
      arguments: args, risk: risk as RiskLevel, reason,
      confidence, expires_at_ms: now + 60_000,
      estimated_compute_units: compute as number,
      estimated_storage_bytes: storage as number,
    });
  }
  return { summary, proposals };
}

export async function planWithModel(
  provider: ModelProvider,
  agent: AgentV2,
  context: AdaptationContext,
  enabledTools: string[],
): Promise<ParsedActionPlan> {
  const messages = buildAgentMessages(agent, context, provider.dataBoundary);
  const [systemMessage, ...contextMessages] = messages;
  if (!systemMessage || systemMessage.role !== "system") {
    throw new Error("Agent context must begin with a system instruction");
  }
  const planningInstruction = actionPlanInstruction(enabledTools);
  const plannedMessages: ModelMessage[] = [
    { role: "system", content: systemMessage.content + "\n\n" + planningInstruction.content },
    ...contextMessages,
  ];
  const result = await provider.complete({
    model: provider.modelId,
    messages: plannedMessages,
    temperature: 0.2,
    max_tokens: 1600,
  });
  return parseActionPlan(result.content, agent.agent_id, enabledTools);
}
