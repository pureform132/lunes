const BRIDGE_URL = 'https://chasing-oasis-cackle.ngrok-free.dev';

export const localBridge = {
  async estado() {
    const res = await fetch(`${BRIDGE_URL}/estado`);
    if (!res.ok) throw new Error('Error al consultar estado');
    return res.json();
  },

  async perifericos(accion: string, valor?: string) {
    const res = await fetch(`${BRIDGE_URL}/perifericos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion, valor }),
    });
    if (!res.ok) throw new Error('Error en perifericos');
    return res.json();
  },

  async sistema(comando: string) {
    const res = await fetch(`${BRIDGE_URL}/sistema`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ comando }),
    });
    if (!res.ok) throw new Error('Error en sistema');
    return res.json();
  },

  async software(accion: string, target?: string) {
    const res = await fetch(`${BRIDGE_URL}/software`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion, target }),
    });
    if (!res.ok) throw new Error('Error en software');
    return res.json();
  },

  async memoriaLeer() {
    const res = await fetch(`${BRIDGE_URL}/memoria`, { method: 'GET' });
    if (!res.ok) throw new Error('Error al leer memoria');
    return res.json();
  },

  async memoriaEscribir(texto: string) {
    const res = await fetch(`${BRIDGE_URL}/memoria`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto }),
    });
    if (!res.ok) throw new Error('Error al escribir memoria');
    return res.json();
  },

  // Claude Code / Advanced PC Integration
  async terminal(comando: string) {
    const res = await fetch(`${BRIDGE_URL}/terminal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ comando }),
    });
    if (!res.ok) throw new Error('Error al ejecutar comando de terminal');
    return res.json();
  },

  async archivo(accion: string, ruta: string, contenido?: string) {
    const res = await fetch(`${BRIDGE_URL}/archivo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion, ruta, contenido }),
    });
    if (!res.ok) throw new Error('Error al gestionar archivo');
    return res.json();
  },

  // Retain for biometric fallback compatibility
  async verificarVoz(audioData: number[], masterVoiceprint: number[]): Promise<{ similarity: number; success: boolean }> {
    try {
      const response = await fetch(`${BRIDGE_URL}/biometria`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audio: audioData, master: masterVoiceprint }),
      });
      if (!response.ok) return { similarity: 0, success: false };
      return response.json();
    } catch (e) {
      console.error("Bridge biometrics failed:", e);
      return { similarity: 0, success: false };
    }
  }
};
