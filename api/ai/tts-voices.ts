import type { VercelRequest, VercelResponse } from "@vercel/node";

const VOICES_TIMEOUT_MS = 6000;

function timeoutSignal(timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Timeout de ${timeoutMs}ms excedido al cargar voces`));
  }, timeoutMs);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }

  const apiKey = process.env.CARTESIA_API_KEY;
  if (!apiKey) {
    res.status(503).json({
      error: "missing_env",
      message: "Falta configurar CARTESIA_API_KEY en las variables de entorno de Vercel.",
    });
    return;
  }

  try {
    const timeout = timeoutSignal(VOICES_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch("https://api.cartesia.ai/voices", {
        method: "GET",
        signal: timeout.signal,
        headers: {
          "X-API-Key": apiKey,
          "Cartesia-Version": "2024-06-10",
        },
      });
    } finally {
      timeout.clear();
    }

    if (!response.ok) {
      const errText = await response.text();
      res.status(response.status).json({
        error: "provider_error",
        provider: "cartesia",
        details: errText,
      });
      return;
    }

    const voices = await response.json();
    res.status(200).json(voices);
  } catch (error: any) {
    const timedOut = /timeout|excedido|abort/i.test(error?.message || String(error));
    res.status(timedOut ? 504 : 500).json({
      error: timedOut ? "voices_timeout" : "voices_error",
      message: error?.message || String(error),
    });
  }
}
