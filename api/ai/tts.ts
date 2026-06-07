import type { VercelRequest, VercelResponse } from "@vercel/node";

const TTS_TIMEOUT_MS = 8000;

function timeoutSignal(timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Timeout de ${timeoutMs}ms excedido en TTS`));
  }, timeoutMs);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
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

  const { transcript, voiceId } = req.body;
  if (!transcript) {
    res.status(400).json({ error: "missing_transcript", message: "Falta el transcrito para procesar." });
    return;
  }

  try {
    const timeout = timeoutSignal(TTS_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch("https://api.cartesia.ai/tts/bytes", {
        method: "POST",
        signal: timeout.signal,
        headers: {
          "X-API-Key": apiKey,
          "Cartesia-Version": "2024-06-10",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          transcript,
          model_id: "sonic-multilingual",
          voice: {
            mode: "id",
            id: voiceId || "3953ee4e-3c6d-42c5-8848-93447bc10823",
          },
          output_format: {
            container: "raw",
            encoding: "pcm_s16le",
            sample_rate: 24000,
          },
        }),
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

    const arrayBuffer = await response.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString("base64");
    res.status(200).json({ audio: base64 });
  } catch (error: any) {
    const timedOut = /timeout|excedido|abort/i.test(error?.message || String(error));
    res.status(timedOut ? 504 : 500).json({
      error: timedOut ? "tts_timeout" : "tts_error",
      message: error?.message || String(error),
    });
  }
}
