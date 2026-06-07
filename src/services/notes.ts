export interface Note {
  id: string;
  content: string;
  createdAt: string;
}

export function getNotes(): Note[] {
  try { return JSON.parse(localStorage.getItem('lunes_notes') || '[]'); } catch { return []; }
}

export function saveNotes(notes: Note[]) {
  localStorage.setItem('lunes_notes', JSON.stringify(notes));
}
