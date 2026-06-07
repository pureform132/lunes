import type { VercelRequest, VercelResponse } from "@vercel/node";
import { parseGatewayBody, runGatewayChat } from "./_shared";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }

  try {
    const body = parseGatewayBody(req.body);
    const prompt = [
      body.systemInstruction || "",
      typeof body.message === "string" ? body.message : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    const result = await runGatewayChat({
      ...body,
      history: [],
      message: { message: prompt },
      tools: body.tools || [],
      temperature: body.temperature ?? 0.2,
    });
    res.status(result.status).json(result.body);
  } catch (error: any) {
    res.status(500).json({
      error: "delegate_error",
      message: error?.message || String(error),
    });
  }
}
