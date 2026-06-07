import type { VercelRequest, VercelResponse } from '@vercel/node';

const CARTESIA_KEY = process.env.CARTESIA_API_KEY || "";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    if (!CARTESIA_KEY) return res.status(500).json({ error: "CARTESIA_API_KEY not configured" });

    const { text } = req.body;
    if (!text) return res.status(400).json({ error: "text required" });

    let processedText = text.replace(/\[.*?\]/gi, "").trim();
    const cleanedTranscript = processedText
      .replace(/```[\s\S]*?```/g, "")
      .replace(/`[\s\S]*?`/g, "")
      .replace(/https?:\/\/\S+/gi, "")
      .replace(/<[^>]*>/g, "")
      .trim();

    if (!/[a-zA-Z0-9áéíóúÁÉÍÓÚñÑ]/.test(cleanedTranscript)) {
      return res.json({ base64: null });
    }

    const ttsRes = await fetch("https://api.cartesia.ai/tts/bytes", {
      method: "POST",
      headers: {
        "X-API-Key": CARTESIA_KEY,
        "Cartesia-Version": "2024-06-10",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        transcript: cleanedTranscript.substring(0, 800),
        model_id: "sonic-multilingual",
        voice: { mode: "id", id: "a0e99841-438e-4e61-b8e7-40f76bb9bcaa" },
        output_format: { container: "raw", encoding: "pcm_s16le", sample_rate: 24000 },
        language: "es",
      }),
    });

    if (!ttsRes.ok) {
      const errText = await ttsRes.text();
      return res.status(ttsRes.status).json({ error: errText });
    }

    const arrayBuffer = await ttsRes.arrayBuffer();
    const base64 = typeof btoa === "function"
      ? btoa(String.fromCharCode(...new Uint8Array(arrayBuffer)))
      : Buffer.from(arrayBuffer).toString("base64");

    return res.json({ base64 });
  } catch (e: any) {
    console.error("api/speech error:", e);
    return res.status(500).json({ error: e?.message || String(e) });
  }
}
