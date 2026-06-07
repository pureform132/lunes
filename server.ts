import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import ytSearch from "yt-search";
import { getChatSession, generateSpeech } from "./src/services/ai.js";
import { bringToLife } from "./src/services/gemini.js";

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: "50mb" }));

  app.get("/api/search-music", async (req, res) => {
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
  });

  app.post("/api/chat-message", async (req, res: any) => {
    try {
      const { mode, history, memoryContext, modelOverride, message } = req.body;
      const session = getChatSession(history, mode || "normal", memoryContext || "", modelOverride || null);
      const result = await session.sendMessage(message);
      res.json(result);
    } catch (e: any) {
      console.error("Error in server chat proxy:", e);
      res.status(500).json({ error: e.message || String(e) });
    }
  });

  app.post("/api/bring-to-life", async (req, res: any) => {
    try {
      const { prompt, imageBase64 } = req.body;
      const text = await bringToLife(prompt, imageBase64);
      res.json({ text });
    } catch (e: any) {
      console.error("Error in server bring-to-life proxy:", e);
      res.status(500).json({ error: e.message || String(e) });
    }
  });

  app.post("/api/generate-speech", async (req, res: any) => {
    try {
      const { text } = req.body;
      const base64 = await generateSpeech(text);
      res.json({ base64 });
    } catch (e: any) {
      console.error("Error in server generate-speech proxy:", e);
      res.status(500).json({ error: e.message || String(e) });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
