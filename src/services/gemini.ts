import { fetchWithTimeout } from "./fetch-utils";

export async function bringToLife(prompt: string, imageBase64?: string): Promise<string> {
  let parts: any[] = [];

  if (imageBase64) {
    const match = imageBase64.match(/^data:(image\/[a-zA-Z]+);base64,(.+)$/);
    if (match) {
      parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
    }
  }
  parts.push({ text: prompt });

  const systemInstruction = `
    Eres el "Motor de Esquemas L.U.N.E.S." - arquitecto de interfaces y maestro en ingenieria.
    Tu tarea es crear una app web profesional, moderna y funcional en un solo archivo HTML.

    ESTILO DE DISENO (ESTRICTO):
    1. ESTILO MODERNO OSCURO: Inspirado en ChatGPT, Claude, Linear, Vercel. Interfaz limpia y minimalista.
    2. FONDOS: Grises oscuros (#171717, #212121, #1a1a1a). Sin neones fuertes ni HUDs militares.
    3. COLORES: Texto primario #ececec, secundario #b4b4b4, terciario #8e8e8e. Acentos sutiles.
    4. TIPOGRAFIA: System fonts (-apple-system, Inter, sans-serif).
    5. BORDES REDONDEADOS: rounded-xl, rounded-2xl, rounded-full para pills.
    6. EFECTOS: Sombras sutiles, glass panels con backdrop-blur. Sin neon glows.

    REGLAS TECNICAS:
    - Devuelve SOLO el codigo HTML completo. Sin markdown.
    - Usa Tailwind CSS via CDN.
    - Todo embebido en un solo archivo.
    - NO uses React, JSX. Vanilla JS DOM puro.
  `;

  try {
    const res = await fetchWithTimeout("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gemini-2.5-pro-preview-06-05",
        contents: { parts },
        config: { systemInstruction, temperature: 0.1 },
      }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: "Unknown" }));
      throw new Error(err.error || `Gemini error ${res.status}`);
    }

    const data = await res.json();
    let text = data.text || "";
    const match = text.match(/\`\`\`(?:html|xml|vue)?\s*\n([\s\S]*?)\`\`\`/i);
    if (match) text = match[1];
    else {
      const anyMatch = text.match(/\`\`\`\w*\s*\n([\s\S]*?)\`\`\`/);
      if (anyMatch) text = anyMatch[1];
      else text = text.replace(/\`\`\`html\n?/g, '').replace(/\`\`\`/g, '');
    }
    return text.trim();
  } catch (err: any) {
    console.error("Error with Gemini API in bringToLife:", err);
    throw err;
  }
}
