export type ModelRole = "system" | "user" | "assistant";
export interface ModelMessage { role: ModelRole; content: string }
export interface ModelRequest {
  model: string;
  messages: ModelMessage[];
  temperature?: number;
  max_tokens?: number;
}
export interface ModelResponse {
  content: string;
  model: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}
export interface ModelProvider {
  readonly providerId: string;
  readonly modelId: string;
  readonly dataBoundary: "LOCAL" | "REMOTE";
  complete(request: ModelRequest): Promise<ModelResponse>;
}
export interface OpenAICompatibleConfig {
  providerId: string;
  modelId: string;
  baseUrl: string;
  apiKey?: string;
  allowRemoteInference: boolean;
  fetcher?: typeof fetch;
}

function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

export class OpenAICompatibleProvider implements ModelProvider {
  readonly providerId: string;
  readonly modelId: string;
  readonly dataBoundary: "LOCAL" | "REMOTE";
  private readonly endpoint: string;
  private readonly fetcher: typeof fetch;

  constructor(private readonly config: OpenAICompatibleConfig) {
    const url = new URL(config.baseUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error("Inference endpoint must use HTTP or HTTPS");
    }
    const localEndpoint = isLocalHost(url.hostname);
    if (!localEndpoint && !config.allowRemoteInference) {
      throw new Error("Remote inference is disabled until the participant explicitly consents");
    }
    this.dataBoundary = localEndpoint ? "LOCAL" : "REMOTE";
    if (!config.modelId.trim()) throw new Error("Model ID is required");
    this.providerId = config.providerId;
    this.modelId = config.modelId;
    this.endpoint = url.toString().replace(/\/+$/, "") + "/chat/completions";
    this.fetcher = config.fetcher ?? fetch;
  }

  async complete(request: ModelRequest): Promise<ModelResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      const response = await this.fetcher(this.endpoint, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "content-type": "application/json",
          ...(this.config.apiKey ? { authorization: "Bearer " + this.config.apiKey } : {}),
        },
        body: JSON.stringify({
          model: this.modelId,
          messages: request.messages,
          temperature: request.temperature ?? 0.4,
          max_tokens: request.max_tokens ?? 1024,
        }),
      });
      const body = await response.json().catch(() => null) as unknown;
      if (!response.ok) {
        const record = body && typeof body === "object" ? body as Record<string, unknown> : {};
        const message = typeof record.error === "string" ? record.error : "Inference provider request failed";
        throw new Error("Provider HTTP " + response.status + ": " + message);
      }
      if (!body || typeof body !== "object") throw new Error("Provider returned a non-object response");
      const choices = (body as Record<string, unknown>).choices;
      if (!Array.isArray(choices) || choices.length === 0) throw new Error("Provider returned no completion choices");
      const first = choices[0];
      if (!first || typeof first !== "object") throw new Error("Provider returned malformed completion choice");
      const message = (first as Record<string, unknown>).message;
      if (!message || typeof message !== "object") throw new Error("Provider returned no completion message");
      const content = (message as Record<string, unknown>).content;
      if (typeof content !== "string") throw new Error("Provider returned a non-text completion");
      const usageRaw = (body as Record<string, unknown>).usage;
      const usage = usageRaw && typeof usageRaw === "object"
        ? usageRaw as ModelResponse["usage"] : undefined;
      return {
        content,
        model: typeof (body as Record<string, unknown>).model === "string"
          ? (body as Record<string, unknown>).model as string : this.modelId,
        ...(usage ? { usage } : {}),
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
