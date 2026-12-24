export const APP_VERSION = '1.0.0';
export const APP_NAME = 'L.U.N.E.S.';
export const APP_TAGLINE = 'Local Unified Neural Execution System';

export const COLUMNS = ['backlog', 'ready', 'in_progress', 'review', 'blocked', 'done'] as const;

export const COLUMN_LABELS: Record<string, string> = {
  backlog: 'Backlog',
  ready: 'Listo',
  in_progress: 'En curso',
  review: 'Revisión',
  blocked: 'Bloqueado',
  done: 'Hecho',
};

export const PRIORITY_LABELS: Record<string, string> = {
  low: 'Baja',
  medium: 'Media',
  high: 'Alta',
  urgent: 'Urgente',
};
