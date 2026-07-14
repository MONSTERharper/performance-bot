/**
 * Thin client for a local Ollama server.
 *
 * Uses the native Node fetch (Node 18+) and the /api/chat endpoint which
 * accepts an OpenAI-style messages array and streams newline-delimited JSON.
 */

const BASE_URL = (process.env.OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/$/, "");
const MODEL = process.env.OLLAMA_MODEL || "qwen3:32b";
const TEMPERATURE = Number(process.env.OLLAMA_TEMPERATURE ?? "0.7");
const NUM_CTX = Number(process.env.OLLAMA_NUM_CTX ?? "8192");
// Optional GPU layer count. Unset => Ollama auto-splits the model across VRAM
// (as many layers as fit) and system RAM (the remainder) — hybrid offload.
const NUM_GPU = process.env.OLLAMA_NUM_GPU ? Number(process.env.OLLAMA_NUM_GPU) : undefined;

/** Shared Ollama run options (temperature, context window, optional GPU layers). */
function runOptions(temperature?: number): Record<string, any> {
  const options: Record<string, any> = {
    temperature: temperature ?? TEMPERATURE,
    num_ctx: NUM_CTX
  };
  if (NUM_GPU !== undefined && !Number.isNaN(NUM_GPU)) options.num_gpu = NUM_GPU;
  return options;
}

export interface OllamaMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
}

export interface OllamaToolCall {
  name: string;
  arguments: Record<string, any>;
}

export const ollamaModel = MODEL;
export const ollamaBaseUrl = BASE_URL;

/**
 * Stream a chat completion token-by-token. Yields raw text deltas.
 * Throws if the server is unreachable or returns a non-OK status so callers
 * can fall back gracefully.
 */
export async function* streamOllamaChat(
  messages: OllamaMessage[],
  opts: { model?: string; temperature?: number; signal?: AbortSignal } = {}
): AsyncGenerator<string, void, unknown> {
  const res = await fetch(`${BASE_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: opts.signal,
    body: JSON.stringify({
      model: opts.model || MODEL,
      messages,
      stream: true,
      // Qwen3 supports a "thinking" mode; keep it off for snappy chat replies.
      think: false,
      options: runOptions(opts.temperature)
    })
  });

  if (!res.ok || !res.body) {
    const detail = await safeText(res);
    throw new Error(`Ollama chat failed (${res.status}): ${detail}`);
  }

  const reader = (res.body as any).getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let newlineIndex: number;
    while ((newlineIndex = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newlineIndex).trim();
      buffer = buffer.slice(newlineIndex + 1);
      if (!line) continue;
      try {
        const json = JSON.parse(line);
        const delta = json?.message?.content;
        if (delta) yield delta as string;
        if (json?.done) return;
      } catch {
        // Ignore partial / malformed lines; they'll complete on next chunk.
      }
    }
  }
}

/**
 * Non-streaming chat completion. Returns the full assistant text.
 * `format: "json"` asks Ollama to constrain output to valid JSON.
 */
export async function ollamaChat(
  messages: OllamaMessage[],
  opts: { model?: string; temperature?: number; format?: "json" } = {}
): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: opts.model || MODEL,
      messages,
      stream: false,
      think: false,
      ...(opts.format ? { format: opts.format } : {}),
      options: runOptions(opts.temperature)
    })
  });

  if (!res.ok) {
    const detail = await safeText(res);
    throw new Error(`Ollama chat failed (${res.status}): ${detail}`);
  }

  const json: any = await res.json();
  return json?.message?.content ?? "";
}

/**
 * Non-streaming chat with function/tool calling. Returns any assistant text
 * plus the structured tool calls the model chose (used for query routing).
 */
export async function ollamaChatWithTools(
  messages: OllamaMessage[],
  tools: any[],
  opts: { model?: string; temperature?: number } = {}
): Promise<{ content: string; toolCalls: OllamaToolCall[] }> {
  const res = await fetch(`${BASE_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: opts.model || MODEL,
      messages,
      tools,
      stream: false,
      think: false,
      options: runOptions(opts.temperature)
    })
  });

  if (!res.ok) {
    const detail = await safeText(res);
    throw new Error(`Ollama tool chat failed (${res.status}): ${detail}`);
  }

  const json: any = await res.json();
  const msg = json?.message ?? {};
  const toolCalls: OllamaToolCall[] = (msg.tool_calls || []).map((tc: any) => {
    const raw = tc?.function?.arguments;
    let args: Record<string, any> = {};
    if (typeof raw === "string") {
      try {
        args = JSON.parse(raw);
      } catch {
        args = {};
      }
    } else if (raw && typeof raw === "object") {
      args = raw;
    }
    return { name: tc?.function?.name, arguments: args };
  });
  return { content: msg.content || "", toolCalls };
}

/**
 * Health probe: is the Ollama server up, and is the configured model present?
 */
export async function checkOllama(): Promise<{
  reachable: boolean;
  model: string;
  modelInstalled: boolean;
  models: string[];
  error?: string;
}> {
  try {
    const res = await fetch(`${BASE_URL}/api/tags`, { method: "GET" });
    if (!res.ok) {
      return { reachable: false, model: MODEL, modelInstalled: false, models: [], error: `HTTP ${res.status}` };
    }
    const json: any = await res.json();
    const models: string[] = (json?.models || []).map((m: any) => m.name);
    const modelInstalled = models.some((m) => m === MODEL || m.startsWith(MODEL.split(":")[0]) && m.includes(MODEL));
    return { reachable: true, model: MODEL, modelInstalled: models.includes(MODEL) || modelInstalled, models };
  } catch (err: any) {
    return { reachable: false, model: MODEL, modelInstalled: false, models: [], error: err?.message || String(err) };
  }
}

async function safeText(res: Response): Promise<string> {
  try {
    return (await res.text()).slice(0, 500);
  } catch {
    return "<no body>";
  }
}
