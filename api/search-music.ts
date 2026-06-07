import type { VercelRequest, VercelResponse } from '@vercel/node';
import ytSearch from "yt-search";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const q = req.query.q;
    if (!q) return res.status(400).json({ error: "Missing query" });
    const r = await ytSearch(q as string);
    const videos = r.videos;
    if (videos.length > 0) {
      res.json({ videoId: videos[0].videoId, title: videos[0].title });
    } else {
      res.status(404).json({ error: "Not found" });
    }
  } catch(e) {
    res.status(500).json({ error: "Search failed" });
  }
}
