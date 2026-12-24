import type { McpStatus } from './types';

export interface McpStatusMeta {
  glyph: string;
  label: string;
}

export const MCP_STATUS_META: Record<McpStatus, McpStatusMeta> = {
  connected: { glyph: '❀', label: 'Conectado' },
  connecting: { glyph: '◌', label: 'Conectando' },
  disabled: { glyph: '❀', label: 'Desactivado' },
  error: { glyph: '✕', label: 'Error' },
  'needs-auth': { glyph: '✿', label: 'Requiere inicio de sesión' },
};

export function isMcpStatus(value: unknown): value is McpStatus {
  return (
    value === 'connected' ||
    value === 'connecting' ||
    value === 'disabled' ||
    value === 'error' ||
    value === 'needs-auth'
  );
}

/** Normaliza estados heredados del servidor (`needs_auth`, `connected: true`…). */
export function normalizeMcpStatus(status: unknown, connected?: unknown): McpStatus {
  if (isMcpStatus(status)) return status;
  if (connected === true) return 'connected';
  if (status === 'needs_auth' || status === 'needsAuth' || status === 'auth' || status === 'unauthorized') {
    return 'needs-auth';
  }
  if (status === 'error' || status === 'failed') return 'error';
  if (status === 'connecting' || status === 'pending') return 'connecting';
  return 'disabled';
}
