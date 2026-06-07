export interface CalendarEvent {
  id: string;
  title: string;
  description: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
}

export function getEvents(): CalendarEvent[] {
  try { return JSON.parse(localStorage.getItem('lunes_events') || '[]'); } catch { return []; }
}
export function saveEvents(events: CalendarEvent[]) {
  localStorage.setItem('lunes_events', JSON.stringify(events));
}
