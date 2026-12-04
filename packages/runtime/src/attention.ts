export interface AttentionSignals {
  urgency: number;
  novelty: number;
  goalRelevance: number;
  predictionError: number;
  threatScore: number;
}
export interface AttentionDecision {
  score: number;
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  shouldInterrupt: boolean;
  signals: AttentionSignals;
}
const clamp = (value: number): number => Math.max(0, Math.min(1, value));
export function scoreAttention(signals: AttentionSignals): AttentionDecision {
  const normalized: AttentionSignals = {
    urgency: clamp(signals.urgency),
    novelty: clamp(signals.novelty),
    goalRelevance: clamp(signals.goalRelevance),
    predictionError: clamp(signals.predictionError),
    threatScore: clamp(signals.threatScore),
  };
  const score = clamp(
    normalized.urgency * 0.25
    + normalized.novelty * 0.15
    + normalized.goalRelevance * 0.25
    + normalized.predictionError * 0.15
    + normalized.threatScore * 0.2,
  );
  const priority = score >= 0.8 ? "URGENT" : score >= 0.6 ? "HIGH" : score >= 0.3 ? "NORMAL" : "LOW";
  return {
    score,
    priority,
    shouldInterrupt: priority === "URGENT" || (priority === "HIGH" && normalized.urgency >= 0.7),
    signals: normalized,
  };
}
