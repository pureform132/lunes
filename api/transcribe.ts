import type { VercelRequest, VercelResponse } from '@vercel/node';

const GROQ_KEY = process.env.GROQ_API_KEY || "";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    if (!GROQ_KEY) return res.status(500).json({ error: "GROQ_API_KEY not configured" });

    const { audioBase64, mimeType } = req.body;
    if (!audioBase64) return res.status(400).json({ error: "audioBase64 required" });

    const binaryStr = atob(audioBase64);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
    const blob = new Blob([bytes], { type: mimeType || "audio/webm" });

    const formData = new FormData();
    formData.append("file", blob, "audio.webm");
    formData.append("model", "whisper-large-v3-turbo");
    formData.append("language", "es");

    const apiRes = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${GROQ_KEY}` },
      body: formData,
    });

    if (!apiRes.ok) {
      const errText = await apiRes.text();
      return res.status(apiRes.status).json({ error: errText });
    }

    const data = await apiRes.json();
    return res.json({ text: data.text || "" });
  } catch (e: any) {
    console.error("api/transcribe error:", e);
    return res.status(500).json({ error: e?.message || String(e) });
  }
}
