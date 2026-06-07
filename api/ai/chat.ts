import type { VercelRequest, VercelResponse } from "@vercel/node";
import { parseGatewayBody, runGatewayChat } from "./_shared";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }

  try {
    const result = await runGatewayChat(parseGatewayBody(req.body));
    res.status(result.status).json(result.body);
  } catch (error: any) {
    res.status(500).json({
      error: "gateway_error",
      message: error?.message || String(error),
    });
  }
}
