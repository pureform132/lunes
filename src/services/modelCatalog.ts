import type { AIModelConfig, AgentRouterDecision } from "../types";

export const ORCHESTRATOR_MODEL_ID = "atlas";
export const ORCHESTRATOR_FALLBACK_MODEL_ID = "hermes";

const MODEL_LIMITS: Record<string, { rpm: number; tpm: number; context: number }> = {
  zai: { rpm: 120, tpm: 100000, context: 128000 },
  moonshot: { rpm: 60, tpm: 80000, context: 128000 },
  gemini: { rpm: 1500, tpm: 1000000, context: 1000000 },
  groq: { rpm: 30, tpm: 50000, context: 128000 },
};

export const AI_MODELS: AIModelConfig[] = [
  {
    id: "atlas",
    alias: "Atlas",
    displayName: "Atlas",
    provider: "zai",
    model: "glm-5.1",
    role: "orchestrator",
    function: "Orquestador principal y router agentico",
    supportsTools: true,
    preferredForAgenticRouter: true,
  },
  {
    id: "vulcano",
    alias: "Vulcano",
    displayName: "Vulcano",
    provider: "zai",
    model: "glm-5",
    role: "engineer",
    function: "Ingenieria profunda y planificacion larga",
    supportsTools: true,
  },
  {
    id: "hermes",
    alias: "Hermes",
    displayName: "Hermes",
    provider: "zai",
    model: "glm-5-turbo",
    role: "processor",
    function: "Tool calling rapido y cadenas largas",
    supportsTools: true,
    preferredForAgenticRouter: true,
  },
  {
    id: "oraculo",
    alias: "Oraculo",
    displayName: "Oraculo",
    provider: "moonshot",
    model: "kimi-k2.5",
    role: "reasoning",
    function: "Razonamiento profundo y analisis",
    supportsTools: true,
  },
  {
    id: "daedalus",
    alias: "Daedalus",
    displayName: "Daedalus",
    provider: "gemini",
    model: "gemini-2.0-flash",
    role: "coder",
    function: "Codigo complejo y tareas intensivas cortas",
    supportsTools: true,
  },
  {
    id: "nitro",
    alias: "Nitro",
    displayName: "Nitro",
    provider: "groq",
    model: "llama-3.3-70b-versatile",
    role: "processor",
    function: "Logs, extraccion y procesamiento veloz",
    supportsTools: true,
  },
  {
    id: "forja",
    alias: "Forja",
    displayName: "Forja",
    provider: "groq",
    model: "qwen-2.5-coder-32b",
    role: "coder",
    function: "Codigo y fallback de ingenieria",
    supportsTools: true,
  },
];

export function resolveAIModel(modelIdOrAlias?: string | null): AIModelConfig {
  const key = (modelIdOrAlias || ORCHESTRATOR_MODEL_ID).trim().toLowerCase();
  return (
    AI_MODELS.find(
      (model) =>
        model.id.toLowerCase() === key ||
        model.alias.toLowerCase() === key ||
        model.displayName.toLowerCase() === key ||
        model.model.toLowerCase() === key,
    ) || AI_MODELS[0]
  );
}

export function getModelAliases(): string[] {
  return AI_MODELS.flatMap((model) => [
    model.id,
    model.alias,
    model.displayName,
    model.model,
  ]);
}

export function getModelLimit(provider: string): { rpm: number; tpm: number; context: number } {
  return MODEL_LIMITS[provider] || { rpm: 60, tpm: 50000, context: 128000 };
}

export function shouldUseAgenticRouter(
  text: string,
  selectedModelId?: string | null,
  detectedFunctionCalls: number = 0,
): AgentRouterDecision {
  const normalized = text.toLowerCase();
  const selected = resolveAIModel(selectedModelId);
  const complexSignals = [
    /agente|agentico|autonom|react|o\.?i\.?p|router|deleg/i,
    /debug|depur|arregl|error|fallo|stack trace|log/i,
    /crear|modificar|editar|escribir|archivo|workspace|repo|proyecto/i,
    /desplegar|vercel|build|npm|instalar|terminal|comando/i,
    /investiga|analiza|audita|exhaustiv|profund|varios pasos/i,
    /completa todo|ejecuta todo|hasta terminar|no te detengas/i,
  ];
  const matchedSignals = complexSignals.filter((rx) => rx.test(normalized)).length;
  const estimatedTools =
    detectedFunctionCalls ||
    Math.min(
      8,
      matchedSignals +
        (normalized.length > 280 ? 2 : 0) +
        ((normalized.match(/\by\b|\bluego\b|\bdespues\b|\bademas\b/g) || [])
          .length > 2
          ? 2
          : 0),
    );
  const mustUseAgentic =
    detectedFunctionCalls > 4 ||
    estimatedTools > 3 ||
    /agente|agentico|autonom|o\.?i\.?p|completa todo|ejecuta todo/i.test(
      normalized,
    );

  return {
    mode: mustUseAgentic ? "agentic" : "direct",
    reason: mustUseAgentic
      ? "La tarea exige una cadena larga de acciones, delegacion o verificacion."
      : "La tarea parece simple y cabe en ejecucion directa.",
    predictedToolCalls: estimatedTools,
    selectedModel: selected.id,
    orchestrationModel: ORCHESTRATOR_MODEL_ID,
  };
}
