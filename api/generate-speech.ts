import type { VercelRequest, VercelResponse } from '@vercel/node';

const CARTESIA_KEY = process.env.CARTESIA_API_KEY || "";

const fetchWithTimeout = (url: string, options: RequestInit = {}, timeoutMs = 20000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
};

async function getVoiceId(): Promise<string> {
  try {
    const res = await fetchWithTimeout("https://api.cartesia.ai/voices", {
      headers: { "X-API-Key": CARTESIA_KEY, "Cartesia-Version": "2024-06-10" },
    });
    if (!res.ok) return "3953ee4e-3c6d-42c5-8848-93447bc10823";
    const voices = await res.json();
    const spanish = voices.find((v: any) => v.language === "es" || v.languages?.includes("es"));
    return spanish?.id || voices[0]?.id || "3953ee4e-3c6d-42c5-8848-93447bc10823";
  } catch {
    return "3953ee4e-3c6d-42c5-8848-93447bc10823";
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: "Missing text" });

    const cleaned = text.replace(/\[.*?\]/g, "").replace(/```[\s\S]*?```/g, "").replace(/`[\s\S]*?`/g, "").replace(/https?:\/\/\S+/gi, "").replace(/<[^>]*>/g, "").trim();
    if (!/[a-zA-Z0-9]/.test(cleaned)) return res.json({ base64: null });

    const voiceId = await getVoiceId();
    const ttsRes = await fetchWithTimeout("https://api.cartesia.ai/tts/bytes", {
      method: "POST",
      headers: {
        "X-API-Key": CARTESIA_KEY,
        "Cartesia-Version": "2024-06-10",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        transcript: cleaned,
        model_id: "sonic-preview",
        voice: { mode: "id", id: voiceId },
        output_format: { container: "raw", encoding: "pcm_s16le", sample_rate: 24000 },
      }),
    });

    if (!ttsRes.ok) throw new Error(`Cartesia error: ${ttsRes.status}`);
    const arrayBuffer = await ttsRes.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString("base64");
    res.json({ base64 });
  } catch (e: any) {
    console.error("generate-speech error:", e);
    res.status(500).json({ error: e.message || String(e) });
  }
}
