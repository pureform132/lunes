import type { VercelRequest, VercelResponse } from '@vercel/node';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const key = req.query.key as string;
  if (key === "gemini") {
    return res.json({ apiKey: process.env.GEMINI_API_KEY || "" });
  }
  return res.json({ apiKey: "" });
}
