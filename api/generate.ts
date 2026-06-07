import type { VercelRequest, VercelResponse } from '@vercel/node';
import { GoogleGenAI } from "@google/genai";

const GEMINI_KEY = process.env.GEMINI_API_KEY || "";

let ai: GoogleGenAI | null = null;
function getAI() {
  if (!ai && GEMINI_KEY) ai = new GoogleGenAI({ apiKey: GEMINI_KEY });
  return ai;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const instance = getAI();
    if (!instance) return res.status(500).json({ error: "GEMINI_API_KEY not configured" });

    const { model, contents, config } = req.body;
    if (!model || contents === undefined) return res.status(400).json({ error: "model and contents required" });

    const response = await instance.models.generateContent({
      model,
      contents,
      config: config || {},
    });

    const text = response.text || "";
    const candidates = response.candidates || [];
    
    let imageBase64: string | null = null;
    let groundingChunks: any[] = [];
    
    for (const part of candidates[0]?.content?.parts || []) {
      if (part.inlineData) {
        imageBase64 = `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
      }
    }
    
    for (const chunk of candidates[0]?.groundingMetadata?.groundingChunks || []) {
      groundingChunks.push(chunk);
    }

    return res.json({ text, imageBase64, groundingChunks });
  } catch (e: any) {
    console.error("api/generate error:", e);
    return res.status(500).json({ error: e?.message || String(e) });
  }
}
