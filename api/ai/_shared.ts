import type { AIModelConfig } from "../../src/types";
import { resolveAIModel } from "../../src/services/modelCatalog";

type GatewayMessage = {
  role: "user" | "model";
  parts: any[];
};

type GatewayRequest = {
  model?: string | null;
  systemInstruction?: string;
  history?: GatewayMessage[];
  message?: any;
  tools?: any[];
  temperature?: number;
  maxTokens?: number;
};

type OpenAIMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content?: string;
  tool_call_id?: string;
  tool_calls?: any[];
};

type GatewayResult = { status: number; body: any };
type AttemptLog = {
  model: string;
  provider: string;
  status?: number;
  reason: string;
};

const DEFAULT_GATEWAY_TIMEOUT_MS = 8500;
const PRIMARY_ATTEMPT_TIMEOUT_MS = 4200;
const FALLBACK_ATTEMPT_TIMEOUT_MS = 3300;
const MIN_ATTEMPT_TIMEOUT_MS = 900;
const RESPONSE_SAFETY_MARGIN_MS = 350;

const OPENAI_BASE_URLS: Partial<Record<AIModelConfig["provider"], string>> = {
  zai:
    process.env.ZAI_BASE_URL ||
    "https://api.z.ai/api/paas/v4/chat/completions",
  moonshot:
    process.env.MOONSHOT_BASE_URL ||
    "https://api.moonshot.ai/v1/chat/completions",
  groq: "https://api.groq.com/openai/v1/chat/completions",
};

const PROVIDER_KEYS: Partial<Record<AIModelConfig["provider"], string[]>> = {
  zai: ["ZAI_API_KEY", "Z_AI_API_KEY", "ZAI_KEY"],
  moonshot: ["MOONSHOT_API_KEY", "KIMI_API_KEY"],
  groq: ["GROQ_API_KEY"],
  gemini: ["GEMINI_API_KEY", "GOOGLE_API_KEY", "VITE_GEMINI_API_KEY"],
};

export function parseGatewayBody(body: unknown): GatewayRequest {
  if (!body) return {};
  if (typeof body === "string") {
    try {
      return JSON.parse(body);
    } catch {
      return {};
    }
  }
  return body as GatewayRequest;
}

export function missingKeyError(model: AIModelConfig) {
  const envName = (PROVIDER_KEYS[model.provider] || []).join(" o ");
  return {
    error: "missing_env",
    message: `Falta configurar ${envName} en las variables de entorno de Vercel.`,
    provider: model.provider,
    envName,
  };
}

function isValidApiKey(key: string | undefined): boolean {
  if (!key) return false;
  const trimmed = key.trim();
  if (
    trimmed === "" ||
    trimmed.startsWith("tu_") ||
    trimmed.includes("placeholder") ||
    trimmed.startsWith("YOUR_") ||
    trimmed.startsWith("your_") ||
    trimmed.includes("api_key_aqui")
  ) {
    return false;
  }
  return true;
}

function providerApiKey(model: AIModelConfig): string | undefined {
  const envNames = PROVIDER_KEYS[model.provider] || [];
  for (const envName of envNames) {
    const key = process.env[envName];
    if (isValidApiKey(key)) return key;
  }
  return undefined;
}

function configuredGatewayTimeoutMs(): number {
  const raw = Number(process.env.AI_GATEWAY_TIMEOUT_MS || DEFAULT_GATEWAY_TIMEOUT_MS);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_GATEWAY_TIMEOUT_MS;
  return Math.max(3000, Math.min(raw, 55000));
}

function remainingMs(deadline: number): number {
  return Math.max(0, deadline - Date.now() - RESPONSE_SAFETY_MARGIN_MS);
}

function compactError(error: any): string {
  if (!error) return "Error desconocido";
  if (typeof error === "string") return error.slice(0, 500);
  if (error?.message) return String(error.message).slice(0, 500);
  try {
    return JSON.stringify(error).slice(0, 500);
  } catch {
    return String(error).slice(0, 500);
  }
}

function hasTimeoutFailure(attempts: AttemptLog[]): boolean {
  return attempts.some((attempt) => /timeout|tiempo|abort/i.test(attempt.reason));
}

function textFromParts(parts: any[] = []): string {
  return parts
    .map((part) => {
      if (typeof part === "string") return part;
      if (part?.text) return part.text;
      if (part?.functionResponse) return "";
      if (part?.inlineData) return "[archivo adjunto]";
      return "";
    })
    .filter(Boolean)
    .join(" ");
}

function partsFromPayload(payload: any): any[] {
  if (!payload) return [];
  if (typeof payload === "string") return [{ text: payload }];
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.message)) return payload.message;
  if (typeof payload.message === "string") return [{ text: payload.message }];
  if (payload.parts && Array.isArray(payload.parts)) return payload.parts;
  return [{ text: JSON.stringify(payload) }];
}

function normalizeToolSchema(schema: any): any {
  if (!schema) return { type: "object", properties: {} };
  const cloned = JSON.parse(JSON.stringify(schema));
  const walk = (node: any) => {
    if (!node || typeof node !== "object") return;
    if (typeof node.type === "number") {
      const map: Record<number, string> = {
        1: "string",
        2: "number",
        3: "integer",
        4: "boolean",
        5: "array",
        6: "object",
      };
      node.type = map[node.type] || "string";
    }
    if (typeof node.type === "string") node.type = node.type.toLowerCase();
    Object.values(node).forEach(walk);
  };
  walk(cloned);
  return cloned;
}

function toOpenAITools(tools: any[] = []) {
  return tools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description || "",
      parameters: normalizeToolSchema(tool.parameters),
    },
  }));
}

function appendOpenAIMessage(messages: OpenAIMessage[], entry: GatewayMessage) {
  const parts = entry.parts || [];
  const functionResponses = parts.filter((part) => part.functionResponse);
  if (functionResponses.length > 0) {
    functionResponses.forEach((part) => {
      const response = part.functionResponse;
      messages.push({
        role: "tool",
        tool_call_id: response.id || `call_${response.name || "tool"}`,
        content: JSON.stringify(response.response || response),
      });
    });
    return;
  }

  const functionCalls = parts.filter((part) => part.functionCall);
  if (functionCalls.length > 0) {
    messages.push({
      role: "assistant",
      content: textFromParts(parts),
      tool_calls: functionCalls.map((part) => {
        const call = part.functionCall;
        return {
          id: call.id || `call_${call.name || "tool"}`,
          type: "function",
          function: {
            name: call.name,
            arguments: JSON.stringify(call.args || {}),
          },
        };
      }),
    });
    return;
  }

  const content = textFromParts(parts);
  if (!content) return;
  messages.push({
    role: entry.role === "model" ? "assistant" : "user",
    content,
  });
}

function toOpenAIMessages(request: GatewayRequest): OpenAIMessage[] {
  const messages: OpenAIMessage[] = [];
  if (request.systemInstruction) {
    messages.push({ role: "system", content: request.systemInstruction });
  }
  (request.history || []).forEach((entry) => appendOpenAIMessage(messages, entry));
  appendOpenAIMessage(messages, {
    role: "user",
    parts: partsFromPayload(request.message),
  });
  return messages;
}

function parseOpenAIToolCalls(choice: any) {
  const toolCalls = choice?.tool_calls || [];
  return toolCalls.map((toolCall: any) => {
    let args = {};
    try {
      args = JSON.parse(toolCall.function?.arguments || "{}");
    } catch {
      args = {};
    }
    return {
      id: toolCall.id,
      name: toolCall.function?.name,
      args,
    };
  });
}

async function runOpenAICompatible(
  model: AIModelConfig,
  request: GatewayRequest,
  signal?: AbortSignal,
) {
  const apiKey = providerApiKey(model);
  const baseUrl = OPENAI_BASE_URLS[model.provider];
  if (!apiKey) return { status: 503, body: missingKeyError(model) };
  if (!baseUrl) {
    return {
      status: 500,
      body: { error: "provider_not_supported", provider: model.provider, message: `Proveedor ${model.provider} no soportado por el gateway` },
    };
  }

  const response = await fetch(baseUrl, {
    method: "POST",
    signal,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: model.model,
      messages: toOpenAIMessages(request),
      tools:
        request.tools && request.tools.length > 0
          ? toOpenAITools(request.tools)
          : undefined,
      temperature: request.temperature ?? 0.35,
      max_tokens: request.maxTokens ?? 4096,
    }),
  });

  const data = await response.json().catch(async () => ({
    error: await response.text(),
  }));
  if (!response.ok) {
    return {
      status: response.status,
      body: {
        error: "provider_error",
        provider: model.provider,
        details: data,
      },
    };
  }

  const choice = data.choices?.[0]?.message || {};
  const functionCalls = parseOpenAIToolCalls(choice);
  const text = choice.content || "";
  return {
    status: 200,
    body: {
      text,
      functionCalls,
      parts: [
        ...(text ? [{ text }] : []),
        ...functionCalls.map((functionCall: any) => ({ functionCall })),
      ],
      usage: data.usage || null,
      provider: model.provider,
      model: model.model,
    },
  };
}

function toGeminiPart(part: any): any | null {
  if (!part) return null;
  if (typeof part === "string") return { text: part };
  if (part.text) return { text: part.text };
  if (part.inlineData) return { inlineData: part.inlineData };
  if (part.functionCall) return { functionCall: part.functionCall };
  if (part.functionResponse) return { functionResponse: part.functionResponse };
  return null;
}

function toGeminiContents(request: GatewayRequest) {
  const contents = (request.history || [])
    .map((entry) => ({
      role: entry.role === "model" ? "model" : "user",
      parts: (entry.parts || []).map(toGeminiPart).filter(Boolean),
    }))
    .filter((entry) => entry.parts.length > 0);

  const currentParts = partsFromPayload(request.message).map(toGeminiPart).filter(Boolean);
  if (currentParts.length > 0) {
    contents.push({ role: "user", parts: currentParts });
  }

  return contents;
}

async function runGemini(
  model: AIModelConfig,
  request: GatewayRequest,
  signal?: AbortSignal,
) {
  const apiKey = providerApiKey(model);
  if (!apiKey) return { status: 503, body: missingKeyError(model) };

  const body: any = {
    contents: toGeminiContents(request),
    generationConfig: {
      temperature: request.temperature ?? 0.35,
      maxOutputTokens: request.maxTokens ?? 4096,
    },
  };

  if (request.systemInstruction) {
    body.systemInstruction = { parts: [{ text: request.systemInstruction }] };
  }

  if (request.tools && request.tools.length > 0) {
    body.tools = [{ functionDeclarations: request.tools }];
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );

  const data = await response.json().catch(async () => ({
    error: await response.text(),
  }));

  if (!response.ok) {
    return {
      status: response.status,
      body: {
        error: "provider_error",
        provider: model.provider,
        details: data,
      },
    };
  }

  const parts = data.candidates?.[0]?.content?.parts || [];
  const functionCalls = parts
    .filter((part: any) => part.functionCall)
    .map((part: any) => ({
      id: `call_${Math.random().toString(36).slice(2, 10)}`,
      name: part.functionCall.name,
      args: part.functionCall.args || {},
    }));
  const text = parts.map((part: any) => part.text || "").filter(Boolean).join("");

  return {
    status: 200,
    body: {
      text,
      functionCalls,
      parts: [
        ...(text ? [{ text }] : []),
        ...functionCalls.map((functionCall: any) => ({ functionCall })),
      ],
      usage: data.usageMetadata || null,
      provider: model.provider,
      model: model.model,
    },
  };
}

async function runModelWithTimeout(
  model: AIModelConfig,
  request: GatewayRequest,
  timeoutMs: number,
  parentSignal?: AbortSignal,
): Promise<GatewayResult> {
  const controller = new AbortController();
  let timeoutError: Error | null = null;
  const abortFromParent = () => controller.abort(parentSignal?.reason);

  if (parentSignal?.aborted) {
    abortFromParent();
  } else {
    parentSignal?.addEventListener("abort", abortFromParent, { once: true });
  }

  const timer = setTimeout(() => {
    timeoutError = new Error(`Timeout de ${timeoutMs}ms excedido para el modelo ${model.id} (${model.provider})`);
    controller.abort(timeoutError);
  }, timeoutMs);

  try {
    return await (model.provider === "gemini"
      ? runGemini(model, request, controller.signal)
      : runOpenAICompatible(model, request, controller.signal));
  } catch (error: any) {
    if (timeoutError && controller.signal.aborted) {
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener("abort", abortFromParent);
  }
}

async function runSuccessfulAttempt(
  model: AIModelConfig,
  request: GatewayRequest,
  timeoutMs: number,
  attempts: AttemptLog[],
  parentSignal?: AbortSignal,
): Promise<GatewayResult> {
  try {
    const result = await runModelWithTimeout(model, request, timeoutMs, parentSignal);
    if (result.status === 200) {
      return result;
    }
    attempts.push({
      model: model.id,
      provider: model.provider,
      status: result.status,
      reason: compactError(result.body),
    });
    const upstreamError: any = new Error(`Upstream ${model.id} retorno ${result.status}: ${compactError(result.body)}`);
    upstreamError.loggedAttempt = true;
    throw upstreamError;
  } catch (error: any) {
    if (!error?.loggedAttempt) {
      attempts.push({
        model: model.id,
        provider: model.provider,
        reason: compactError(error),
      });
    }
    throw error;
  }
}

function withFallbackNotice(result: GatewayResult, model: AIModelConfig): GatewayResult {
  if (result.body && typeof result.body.text === "string" && !result.body.text.trim().startsWith("{")) {
    result.body.text = `[L.U.N.E.S: Auto-recuperacion activa - Fallback a ${model.displayName}]\n\n` + result.body.text;
  }
  return result;
}

async function runFallbackRace(
  models: AIModelConfig[],
  request: GatewayRequest,
  timeoutMs: number,
  attempts: AttemptLog[],
): Promise<GatewayResult> {
  const controller = new AbortController();
  const tasks = models.map((fallbackModel) =>
    runSuccessfulAttempt(fallbackModel, request, timeoutMs, attempts, controller.signal).then((result) => {
      controller.abort(new Error(`Fallback resuelto por ${fallbackModel.id}`));
      return withFallbackNotice(result, fallbackModel);
    }).catch(() => null),
  );

  try {
    return await Promise.any(tasks);
  } finally {
    controller.abort(new Error("Fallback race finalizada"));
  }
}

async function runGatewayChatLegacy(request: GatewayRequest): Promise<GatewayResult> {
  const model = resolveAIModel(request.model);
  
  console.log(`[Gateway] Petición entrante para modelo: ${model.id} (proveedor: ${model.provider})`);

  // Intento 1: Llamar al modelo principal solicitado
  try {
    const apiKey = providerApiKey(model);
    if (!apiKey) {
      throw new Error(`Falta configurar la API key válida para ${model.provider}`);
    }

    // Usamos un timeout de 7.5 segundos para la llamada inicial.
    // Esto previene que Vercel cancele con 504 (timeout de 10s en hobby) y nos da tiempo de reaccionar.
    const result = await runModelWithTimeout(model, request, 7500);
    if (result.status === 200) {
      return result;
    }
    
    // Si retornó un código de error de upstream (ej: 401, 429, 500, etc.), lanzamos error para disparar el fallback.
    throw new Error(`Upstream retornó código de error ${result.status}: ${JSON.stringify(result.body)}`);
  } catch (error: any) {
    console.warn(
      `[Gateway] El modelo principal ${model.id} (${model.provider}) falló o excedió el tiempo límite:`,
      error?.message || String(error)
    );
    
    console.log("[Gateway] Iniciando protocolo de recuperación (auto-fallback)...");
  }

  // Lista de modelos alternativos ordenados por prioridad de robustez.
  // Colocamos "forja" (Groq / qwen-2.5-coder-32b) primero, ya que es el que el usuario configuró con su clave válida.
  const fallbackCandidates = ["forja", "hermes", "daedalus", "oraculo", "atlas"];
  
  for (const fallbackId of fallbackCandidates) {
    if (fallbackId === model.id) {
      continue; // No re-intentar el mismo modelo que acaba de fallar
    }

    const fallbackModel = resolveAIModel(fallbackId);
    const fallbackKey = providerApiKey(fallbackModel);
    
    if (!fallbackKey) {
      console.log(`[Gateway] Saltando candidato fallback ${fallbackId} (${fallbackModel.provider}) - API key no válida o ausente.`);
      continue;
    }

    console.log(`[Gateway] Intentando recuperar con fallback: ${fallbackModel.id} (${fallbackModel.provider})...`);
    try {
      // Usamos un timeout de 4.5 segundos para el fallback
      const result = await runModelWithTimeout(fallbackModel, request, 4500);
      if (result.status === 200) {
        console.log(`[Gateway] ¡Recuperación exitosa usando ${fallbackModel.id} (${fallbackModel.provider})!`);
        
        // Opcional: inyectar un aviso en la respuesta para indicar que se usó fallback,
        // pero de forma segura para no romper JSONs ni parsing estructurado si es un agente.
        if (result.body && typeof result.body.text === "string" && !result.body.text.trim().startsWith("{")) {
          result.body.text = `[L.U.N.E.S: Auto-recuperación activa - Fallback a ${fallbackModel.displayName}]\n\n` + result.body.text;
        }
        return result;
      }
      console.warn(`[Gateway] Intento de fallback con ${fallbackModel.id} retornó estado ${result.status}`);
    } catch (fallbackError: any) {
      console.error(
        `[Gateway] Candidato fallback ${fallbackModel.id} falló también:`,
        fallbackError?.message || String(fallbackError)
      );
    }
  }

  // Si falló absolutamente todo o no hay claves válidas configuradas
  return {
    status: 504,
    body: {
      error: "gateway_timeout_or_error",
      message: "L.U.N.E.S no pudo conectar con el proveedor de IA principal y todos los intentos de recuperación automática con proveedores secundarios (como Groq/Gemini) fallaron. Por favor, asegúrate de haber configurado correctamente tu GROQ_API_KEY u otras claves válidas en las variables de entorno de tu host o Vercel.",
    },
  };
}

export async function runGatewayChat(request: GatewayRequest): Promise<GatewayResult> {
  const model = resolveAIModel(request.model);
  const attempts: AttemptLog[] = [];
  const deadline = Date.now() + configuredGatewayTimeoutMs();

  console.log(`[Gateway] Peticion entrante para modelo: ${model.id} (proveedor: ${model.provider})`);

  if (providerApiKey(model)) {
    const primaryTimeout = Math.min(PRIMARY_ATTEMPT_TIMEOUT_MS, remainingMs(deadline));
    if (primaryTimeout >= MIN_ATTEMPT_TIMEOUT_MS) {
      try {
        return await runSuccessfulAttempt(model, request, primaryTimeout, attempts);
      } catch (error: any) {
        console.warn(
          `[Gateway] El modelo principal ${model.id} (${model.provider}) fallo:`,
          compactError(error),
        );
      }
    } else {
      attempts.push({
        model: model.id,
        provider: model.provider,
        reason: "Sin presupuesto de tiempo suficiente para el modelo principal",
      });
    }
  } else {
    attempts.push({
      model: model.id,
      provider: model.provider,
      status: 503,
      reason: `Falta configurar ${(PROVIDER_KEYS[model.provider] || ["API_KEY"]).join(" o ")}`,
    });
  }

  const fallbackCandidates = ["forja", "nitro", "hermes", "daedalus", "oraculo", "atlas", "vulcano"];
  const fallbackModels = fallbackCandidates
    .map((fallbackId) => resolveAIModel(fallbackId))
    .filter((fallbackModel, index, all) =>
      fallbackModel.id !== model.id &&
      providerApiKey(fallbackModel) &&
      all.findIndex((entry) => entry.id === fallbackModel.id) === index,
    )
    .slice(0, 3);

  const fallbackTimeout = Math.min(FALLBACK_ATTEMPT_TIMEOUT_MS, remainingMs(deadline));
  if (fallbackModels.length > 0 && fallbackTimeout >= MIN_ATTEMPT_TIMEOUT_MS) {
    console.log(
      `[Gateway] Iniciando fallback paralelo con: ${fallbackModels.map((entry) => entry.id).join(", ")}`,
    );
    try {
      return await runFallbackRace(fallbackModels, request, fallbackTimeout, attempts);
    } catch (error: any) {
      console.warn("[Gateway] Todos los fallbacks fallaron:", compactError(error));
    }
  }

  const configuredProviders = [model, ...fallbackModels].filter((entry) => providerApiKey(entry));
  const status = configuredProviders.length === 0 ? 503 : hasTimeoutFailure(attempts) ? 504 : 502;

  return {
    status,
    body: {
      error: status === 503 ? "missing_env" : status === 504 ? "gateway_timeout" : "provider_error",
      message:
        status === 503
          ? "L.U.N.E.S no encontro ninguna API key valida para los modelos configurados. Revisa las variables de entorno en Vercel."
          : status === 504
            ? "Los proveedores de IA no respondieron dentro del limite seguro del gateway. L.U.N.E.S corto la espera antes de que Vercel cancelara la funcion."
            : "Los proveedores de IA respondieron con error. Revisa que las claves, modelos y cuotas esten activos.",
      attempts,
    },
  };
}
