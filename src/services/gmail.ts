import { fetchWithTimeout } from "./fetch-utils";

// Gmail API Service via Make.com Webhook
export interface Email {
  id: string;
  threadId: string;
  snippet: string;
  subject: string;
  from: string;
  date: string;
}

const MAKE_WEBHOOK_URL = "https://hook.us2.make.com/bo6evgcycykp0fs31j3iosg7yu0vc14u";

export async function callMakeWebhook(payload: any): Promise<any> {
  try {
    const response = await fetchWithTimeout(MAKE_WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      throw new Error(`Make Webhook failed with status: ${response.status}`);
    }

    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  } catch (e) {
    console.error("Error call to Make Webhook:", e);
    throw e;
  }
}

export async function fetchEmails(maxResults = 10): Promise<Email[]> {
  try {
    const response = await callMakeWebhook({
      action: "read",
      maxResults
    });
    
    // Asumimos que Make devuelve un array de correos o un objeto con ellos
    // Si Make text/plain "Accepted", you might need to adapt. Make usually returns 200 OK Accepted unless explicitly configured to return a Webhook Response module.
    // For a professional setup, Make should use "Webhook Response" to return the emails.
    const emails = Array.isArray(response) ? response : (response?.emails || response?.data || []);
    return emails;
  } catch (e) {
    console.error("Error fetching emails via Make:", e);
    throw e;
  }
}

export async function searchEmails(query: string, maxResults = 10): Promise<Email[]> {
  try {
    const response = await callMakeWebhook({
      action: "search",
      query,
      maxResults
    });
    
    const emails = Array.isArray(response) ? response : (response?.emails || response?.data || []);
    return emails;
  } catch (e) {
    console.error("Error searching emails via Make:", e);
    throw e;
  }
}

export async function sendEmail(to: string, subject: string, body: string): Promise<boolean> {
  try {
    await callMakeWebhook({
      action: "send",
      to,
      subject,
      body
    });
    return true;
  } catch (e) {
    console.error("Error sending email via Make:", e);
    throw e;
  }
}

export async function manageNotion(action: 'create_database' | 'create_item' | 'create_page' | 'search', data: any): Promise<any> {
  try {
    const response = await callMakeWebhook({
      action: `notion_${action}`,
      ...data
    });
    return response;
  } catch (e) {
    console.error(`Error in Notion action ${action}:`, e);
    throw e;
  }
}

export async function mapWebhook(): Promise<boolean> {
  try {
    await callMakeWebhook({
      action: "map_test",
      message: "Paquete de datos reales para mapear el Webhook en Make.com",
      
      // Variables de Gmail
      to: "ejemplo@correo.com",
      subject: "Asunto de prueba",
      body: "Cuerpo del correo electrónico de prueba",
      query: "terminos de busqueda",
      maxResults: 10,
      
      // Variables de Notion
      title: "Título de prueba Notion",
      pageTitle: "Página de prueba",
      content: "Contenido de prueba para la página o el ítem",
      databaseId: "id-base-de-datos-1234",
      emojiIcon: "🚀",
      properties: "{\"Propiedad1\":\"Valor\"}",
      notionAction: "create_page",
      
      timestamp: new Date().toISOString()
    });
    return true;
  } catch (e) {
    console.error("Error mapping webhook:", e);
    throw e;
  }
}

