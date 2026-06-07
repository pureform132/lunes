import { fetchWithTimeout } from "./fetch-utils";

export interface SecurityAlert {
  event: string;
  details?: string;
  timestamp: string;
  ip?: string;
  userAgent: string;
  location?: string;
}

const FORMSPREE_URL = 'https://formspree.io/f/xlgagzrr';

export async function sendSecurityAlert(alert: Partial<SecurityAlert>) {
  try {
    // Get IP address
    let ip = 'Unknown';
    try {
      const response = await fetchWithTimeout('https://api.ipify.org?format=json');
      const data = await response.json();
      ip = data.ip;
    } catch (e) {
      console.error("Failed to fetch IP:", e);
    }

    const fullAlert: SecurityAlert = {
      event: alert.event || 'Unknown Event',
      details: alert.details || 'No details provided',
      timestamp: new Date().toLocaleString(),
      ip: ip,
      userAgent: navigator.userAgent,
      ...alert
    };

    const response = await fetchWithTimeout(FORMSPREE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify(fullAlert)
    });

    if (!response.ok) {
      throw new Error('Failed to send alert to Formspree');
    }

    console.log('Security alert sent successfully:', fullAlert.event);
    return true;
  } catch (error) {
    console.error('Error sending security alert:', error);
    return false;
  }
}
