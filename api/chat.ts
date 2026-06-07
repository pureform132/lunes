import type { VercelRequest, VercelResponse } from '@vercel/node';
import { GoogleGenAI } from "@google/genai";

const GEMINI_KEY = process.env.GEMINI_API_KEY || "";
const DEEPSEEK_KEY = process.env.DEEPSEEK_API_KEY || "";

let geminiAI: GoogleGenAI | null = null;
function getGeminiAI() {
  if (!geminiAI && GEMINI_KEY) geminiAI = new GoogleGenAI({ apiKey: GEMINI_KEY });
  return geminiAI;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const { model, provider, messages, tools, systemInstruction, temperature, maxTokens } = req.body;

    if (provider === "google") {
      const ai = getGeminiAI();
      if (!ai) return res.status(500).json({ error: "GEMINI_API_KEY not configured" });

      const modelName = model || "gemini-2.5-flash";

      const response = await ai.models.generateContent({
        model: modelName,
        contents: messages || "Hello",
        config: {
          systemInstruction: systemInstruction || undefined,
          tools: tools ? [{ functionDeclarations: tools }] : undefined,
          temperature: temperature ?? 0.7,
        },
      });

      let text = response.text || "";
      let functionCalls: any[] = [];
      if (response.functionCalls?.length) {
        functionCalls = response.functionCalls.map((fc: any) => ({
          id: "call_" + Math.random().toString(36).substring(2, 9),
          name: fc.name,
          args: fc.args || {},
        }));
      }

      return res.json({ text, functionCalls });
    }

    if (provider === "deepseek") {
      if (!DEEPSEEK_KEY) return res.status(500).json({ error: "DEEPSEEK_API_KEY not configured" });

      const body: any = {
        model: model || "deepseek-chat",
        messages: messages || [],
        temperature: temperature ?? 0.7,
        max_tokens: maxTokens || 4096,
      };
      if (tools?.length) body.tools = tools;
      if (req.body.thinking) body.thinking = req.body.thinking;
      if (req.body.reasoning_effort) body.reasoning_effort = req.body.reasoning_effort;

      const apiRes = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${DEEPSEEK_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

      if (!apiRes.ok) {
        const errText = await apiRes.text();
        return res.status(apiRes.status).json({ error: errText });
      }

      const data = await apiRes.json();
      const pMsg = data.choices?.[0]?.message;
      let text = pMsg?.content || "";
      let functionCalls: any[] = [];

      if (pMsg?.tool_calls) {
        for (const tc of pMsg.tool_calls) {
          if (tc.function) {
            try {
              functionCalls.push({
                id: tc.id || "call_" + Math.random().toString(36).substring(2, 9),
                name: tc.function.name,
                args: tc.function.arguments ? JSON.parse(tc.function.arguments) : {},
              });
            } catch {}
          }
        }
      }

      return res.json({ text, functionCalls });
    }

    return res.status(400).json({ error: "Unknown provider: " + provider });
  } catch (e: any) {
    console.error("api/chat error:", e);
    return res.status(500).json({ error: e?.message || String(e) });
  }
}
