import type { VercelRequest, VercelResponse } from "@vercel/node";
import { AI_MODELS } from "../../src/services/modelCatalog";

export default function handler(_req: VercelRequest, res: VercelResponse) {
  res.status(200).json({
    models: AI_MODELS.map((model) => ({
      id: model.id,
      alias: model.alias,
      displayName: model.displayName,
      provider: model.provider,
      model: model.model,
      role: model.role,
      function: model.function,
      supportsTools: model.supportsTools,
      preferredForAgenticRouter: !!model.preferredForAgenticRouter,
    })),
  });
}
