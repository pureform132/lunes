import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { appStore, useClient } from '../store/app-store';
import { useResource } from '../lib/use-resource';
import type { Session } from '../lib/types';
import {
  compactNumber,
  downloadJSON,
  fileToJSON,
  formatCost,
  formatDate,
  shortId,
  timeAgo,
} from '../lib/format';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  Skeleton,
} from '../components/ui';
import { Icon } from '../components/Icons';
import '../styles/sessions.css';

export function SessionsView() {
  const client = useClient();
  const resource = useResource((c) => c.sessions(), []);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [query, setQuery] = useState('');
  const [renameTarget, setRenameTarget] = useState<Session | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (resource.data) setSessions(resource.data);
  }, [resource.data]);

  const filtered = sessions.filter((session) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return (
      session.title.toLowerCase().includes(needle) ||
      session.id.toLowerCase().includes(needle) ||
      (session.agent ?? '').toLowerCase().includes(needle)
    );
  });

  const totalTokens = sessions.reduce((sum, session) => sum + (session.tokens ?? 0), 0);
  const totalCost = sessions.reduce((sum, session) => sum + (session.cost ?? 0), 0);
  const branches = sessions.filter((session) => session.parentID).length;

  const createSession = async (): Promise<void> => {
    setBusy(true);
    try {
      const session = await client.createSession({ title: 'Nueva conversación' });
      appStore.openSession(session.id);
      appStore.toast('Sesión creada', session.title);
    } catch (error) {
      appStore.toast('No se pudo crear', error instanceof Error ? error.message : '', 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveRename = async (): Promise<void> => {
    if (!renameTarget) return;
    const title = renameValue.trim();
    if (!title) return;
    setBusy(true);
    try {
      const updated = await client.updateSession(renameTarget.id, { title });
      setSessions((previous) =>
        previous.map((session) =>
          session.id === updated.id ? { ...session, ...updated, title } : session,
        ),
      );
      appStore.toast('Sesión renombrada');
      setRenameTarget(null);
    } catch (error) {
      appStore.toast('No se pudo renombrar', error instanceof Error ? error.message : '', 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (): Promise<void> => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await client.deleteSession(deleteTarget.id);
      setSessions((previous) => previous.filter((session) => session.id !== deleteTarget.id));
      appStore.toast('Sesión eliminada', deleteTarget.title);
      setDeleteTarget(null);
    } catch (error) {
      appStore.toast('No se pudo eliminar', error instanceof Error ? error.message : '', 'error');
    } finally {
      setBusy(false);
    }
  };

  const fork = async (session: Session): Promise<void> => {
    try {
      const branch = await client.forkSession(session.id);
      setSessions((previous) => [branch, ...previous]);
      appStore.toast('Rama creada', branch.title);
    } catch (error) {
      appStore.toast('No se pudo ramificar', error instanceof Error ? error.message : '', 'error');
    }
  };

  const exportOne = async (session: Session): Promise<void> => {
    try {
      const payload = await client.exportSession(session.id);
      downloadJSON(`lunes-${session.id}.json`, payload);
    } catch (error) {
      appStore.toast('No se pudo exportar', error instanceof Error ? error.message : '', 'error');
    }
  };

  const importFile = async (file: File): Promise<void> => {
    try {
      const payload = await fileToJSON(file);
      const session = await client.importSession(payload);
      setSessions((previous) => [session, ...previous]);
      appStore.toast('Sesión importada', session.title);
    } catch (error) {
      appStore.toast('Importación fallida', error instanceof Error ? error.message : '', 'error');
    }
  };

  return (
    <div className="view sessions-view">
      <PageHeader
        meta="Espacio"
        title="Sesiones"
        description="Cada conversación conserva su contexto, su coste y sus ramas."
        actions={
          <>
            <Button
              variant="secondary"
              icon={<Icon name="upload" size={15} />}
              onClick={() => importRef.current?.click()}
            >
              Importar
            </Button>
            <Button
              variant="primary"
              icon={<Icon name="plus" size={15} />}
              loading={busy}
              onClick={() => void createSession()}
            >
              Nueva sesión
            </Button>
            <input
              ref={importRef}
              type="file"
              accept="application/json,.json"
              hidden
              aria-label="Importar sesión JSON"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importFile(file);
                event.target.value = '';
              }}
            />
          </>
        }
      />

      <div className="stat-strip">
        <div className="stat">
          <span className="stat-label">Sesiones</span>
          <strong className="stat-value">{sessions.length}</strong>
        </div>
        <div className="stat">
          <span className="stat-label">Tokens acumulados</span>
          <strong className="stat-value">{compactNumber(totalTokens)}</strong>
        </div>
        <div className="stat">
          <span className="stat-label">Coste acumulado</span>
          <strong className="stat-value">{formatCost(totalCost)}</strong>
        </div>
        <div className="stat">
          <span className="stat-label">Ramas</span>
          <strong className="stat-value">{branches}</strong>
        </div>
        <div className="stat-strip-spacer" />
        <label className="search-field">
          <Icon name="search" size={15} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por título, id o agente"
            aria-label="Buscar sesiones"
          />
        </label>
      </div>

      {resource.loading && sessions.length === 0 ? (
        <div className="session-grid">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <Skeleton key={index} className="skeleton-card" />
          ))}
        </div>
      ) : resource.error && sessions.length === 0 ? (
        <ErrorState message={resource.error} onRetry={resource.reload} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="sessions"
          title={sessions.length === 0 ? 'Todavía no hay sesiones' : 'Ninguna sesión coincide'}
          description={
            sessions.length === 0
              ? 'Abre una conversación nueva o importa un JSON exportado.'
              : 'Prueba con otro título, id o agente.'
          }
          action={
            sessions.length === 0 ? (
              <Button variant="accent" onClick={() => void createSession()}>
                Crear la primera
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => setQuery('')}>
                Limpiar búsqueda
              </Button>
            )
          }
        />
      ) : (
        <div className="session-grid">
          {filtered.map((session, index) => {
            const parent = session.parentID
              ? sessions.find((candidate) => candidate.id === session.parentID)
              : undefined;
            return (
              <article
                key={session.id}
                className="session-card card"
                style={{ '--i': index } as CSSProperties}
              >
                <div className="session-card-top">
                  <Badge tone="neutral">{session.agent ?? 'build'}</Badge>
                  {session.parentID ? (
                    <Badge tone="outline">
                      <Icon name="fork" size={11} /> rama
                    </Badge>
                  ) : null}
                  <span className="session-card-time" title={formatDate(session.updatedAt)}>
                    {timeAgo(session.updatedAt)}
                  </span>
                </div>
                <button
                  type="button"
                  className="session-card-title"
                  onClick={() => appStore.openSession(session.id)}
                >
                  {session.title}
                </button>
                <p className="session-card-meta">
                  <span className="mono">{shortId(session.id)}</span>
                  <span className="meta-sep" />
                  <span>{session.model ?? 'modelo del servidor'}</span>
                  {parent ? (
                    <>
                      <span className="meta-sep" />
                      <span className="session-parent">de «{parent.title}»</span>
                    </>
                  ) : null}
                </p>
                <div className="session-card-stats">
                  <div>
                    <span>Mensajes</span>
                    <strong>{session.messageCount ?? '—'}</strong>
                  </div>
                  <div>
                    <span>Tokens acumulados</span>
                    <strong>{compactNumber(session.tokens ?? 0)}</strong>
                  </div>
                  <div>
                    <span>Coste</span>
                    <strong>{formatCost(session.cost)}</strong>
                  </div>
                </div>
                <div className="session-card-foot">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Icon name="chat" size={14} />}
                    onClick={() => appStore.openSession(session.id)}
                  >
                    Abrir
                  </Button>
                  <div className="card-actions">
                    <IconButton
                      icon={<Icon name="edit" size={15} />}
                      label="Renombrar"
                      size="sm"
                      onClick={() => {
                        setRenameTarget(session);
                        setRenameValue(session.title);
                      }}
                    />
                    <IconButton
                      icon={<Icon name="fork" size={15} />}
                      label="Ramificar"
                      size="sm"
                      onClick={() => void fork(session)}
                    />
                    <IconButton
                      icon={<Icon name="download" size={15} />}
                      label="Exportar JSON"
                      size="sm"
                      onClick={() => void exportOne(session)}
                    />
                    <IconButton
                      icon={<Icon name="trash" size={15} />}
                      label="Eliminar"
                      size="sm"
                      onClick={() => setDeleteTarget(session)}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal
        open={renameTarget !== null}
        onClose={() => setRenameTarget(null)}
        title="Renombrar sesión"
        description="El título también se puede editar desde el Chat."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenameTarget(null)}>
              Cancelar
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void saveRename()}>
              Guardar
            </Button>
          </>
        }
      >
        <Field label="Título" htmlFor="rename-session">
          <Input
            id="rename-session"
            value={renameValue}
            onChange={(event) => setRenameValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void saveRename();
            }}
          />
        </Field>
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="¿Eliminar esta sesión?"
        description={
          deleteTarget
            ? `Se eliminará «${deleteTarget.title}» con todo su historial. No se puede deshacer.`
            : undefined
        }
        confirmLabel="Eliminar"
        tone="danger"
        loading={busy}
        onConfirm={() => void remove()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
