import type { VercelRequest, VercelResponse } from "@vercel/node";

const STT_TIMEOUT_MS = 8000;

function timeoutSignal(timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Timeout de ${timeoutMs}ms excedido en STT`));
  }, timeoutMs);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }

  const GROQ_API_KEY = process.env.GROQ_API_KEY;
  if (!GROQ_API_KEY) {
    res.status(503).json({
      error: "missing_env",
      message: "Falta configurar GROQ_API_KEY en las variables de entorno.",
    });
    return;
  }

  try {
    const { audio, mimeType } = typeof req.body === "object" ? req.body : {};

    if (!audio || typeof audio !== "string") {
      res.status(400).json({ error: "missing_audio", message: "No se recibio audio en base64." });
      return;
    }

    const audioBuffer = Buffer.from(audio, "base64");

    if (audioBuffer.length === 0) {
      res.status(400).json({ error: "empty_audio", message: "El audio esta vacio." });
      return;
    }

    const formData = new FormData();
    const blob = new Blob([audioBuffer], { type: mimeType || "audio/webm" });
    formData.append("file", blob, "audio.webm");
    formData.append("model", "whisper-large-v3-turbo");
    formData.append("language", "es");
    formData.append("response_format", "json");

    const timeout = timeoutSignal(STT_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST",
        signal: timeout.signal,
        headers: { Authorization: `Bearer ${GROQ_API_KEY}` },
        body: formData,
      });
    } finally {
      timeout.clear();
    }

    if (!response.ok) {
      const errText = await response.text();
      res.status(response.status).json({
        error: "groq_stt_error",
        details: errText,
      });
      return;
    }

    const data = await response.json();
    const transcript = data?.text || "";

    res.status(200).json({ text: transcript });
  } catch (error: any) {
    const timedOut = /timeout|excedido|abort/i.test(error?.message || String(error));
    res.status(timedOut ? 504 : 500).json({
      error: timedOut ? "stt_timeout" : "stt_error",
      message: error?.message || String(error),
    });
  }
}
