import { useCallback, useEffect, useRef, useState } from 'react';
import { appStore, useClient } from '../store/app-store';
import { useResource } from '../lib/use-resource';
import { useLunesEvents } from '../lib/sse';
import type { KanbanBoard, KanbanCard, KanbanEvent } from '../lib/types';
import { COLUMN_LABELS, COLUMNS, PRIORITY_LABELS } from '../lib/constants';
import { shortId, timeAgo } from '../lib/format';
import {
  Badge,
  Button,
  ConfirmDialog,
  ErrorState,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  Progress,
  Select,
  Skeleton,
  Textarea,
} from '../components/ui';
import { Icon } from '../components/Icons';
import '../styles/kanban.css';

const INTERVALS = [15_000, 30_000, 60_000, 120_000, 300_000];

function formatInterval(ms: number): string {
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  return `${Math.round(ms / 60_000)} min`;
}

function checklistOf(card: KanbanCard): Array<{ text: string; done: boolean }> {
  return (card.checklist ?? []).map((item) =>
    typeof item === 'string' ? { text: item, done: false } : { text: item.text, done: item.done },
  );
}

interface CardFormState {
  title: string;
  description: string;
  prompt: string;
  priority: string;
  labels: string;
  status: string;
}

const EMPTY_FORM: CardFormState = {
  title: '',
  description: '',
  prompt: '',
  priority: 'medium',
  labels: '',
  status: 'backlog',
};

export function KanbanView() {
  const client = useClient();
  const resource = useResource((c) => c.kanban(), []);
  const [board, setBoard] = useState<KanbanBoard | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [events, setEvents] = useState<KanbanEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<KanbanCard | null>(null);
  const [form, setForm] = useState<CardFormState>(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<KanbanCard | null>(null);
  const [busy, setBusy] = useState(false);
  const [dispatcherBusy, setDispatcherBusy] = useState(false);
  const refreshTimer = useRef<number | null>(null);
  const drawerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!selectedId) return;
    const timer = window.setTimeout(() => drawerRef.current?.focus(), 60);
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setSelectedId(null);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
    };
  }, [selectedId]);

  useEffect(() => {
    if (resource.data) setBoard(resource.data);
  }, [resource.data]);

  useLunesEvents((event) => {
    if (event.type === 'kanban.card.updated' || event.type === 'kanban.dispatcher') {
      if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
      refreshTimer.current = window.setTimeout(() => {
        refreshTimer.current = null;
        resource.reload();
      }, 260);
    }
  });

  useEffect(
    () => () => {
      if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
    },
    [],
  );

  const loadEvents = useCallback(
    async (id: string) => {
      setEventsLoading(true);
      try {
        const list = await client.cardEvents(id);
        setEvents(list);
      } catch (error) {
        appStore.toast('No se pudo cargar el historial', error instanceof Error ? error.message : '', 'error');
      } finally {
        setEventsLoading(false);
      }
    },
    [client],
  );

  useEffect(() => {
    if (!selectedId) {
      setEvents([]);
      return;
    }
    void loadEvents(selectedId);
  }, [selectedId, loadEvents]);

  const selected = board?.cards.find((card) => card.id === selectedId) ?? null;

  const moveCard = async (id: string, status: string): Promise<void> => {
    if (!board) return;
    const card = board.cards.find((item) => item.id === id);
    if (!card || card.status === status) return;
    setBoard({ ...board, cards: board.cards.map((item) => (item.id === id ? { ...item, status } : item)) });
    try {
      await client.moveCard(id, status);
      if (selectedId === id) void loadEvents(id);
    } catch (error) {
      appStore.toast('No se pudo mover la tarjeta', error instanceof Error ? error.message : '', 'error');
    } finally {
      resource.reload();
    }
  };

  const openCreate = (status: string): void => {
    setEditTarget(null);
    setForm({ ...EMPTY_FORM, status });
    setFormOpen(true);
  };

  const openEdit = (card: KanbanCard): void => {
    setEditTarget(card);
    setForm({
      title: card.title,
      description: card.description ?? '',
      prompt: card.prompt ?? '',
      priority: card.priority ?? 'medium',
      labels: (card.labels ?? []).join(', '),
      status: card.status,
    });
    setFormOpen(true);
  };

  const submitForm = async (): Promise<void> => {
    const title = form.title.trim();
    if (!title) return;
    setBusy(true);
    const payload = {
      title,
      description: form.description.trim(),
      prompt: form.prompt.trim(),
      priority: form.priority,
      labels: form.labels
        .split(',')
        .map((label) => label.trim())
        .filter(Boolean),
      status: form.status,
    };
    try {
      if (editTarget) {
        await client.updateCard(editTarget.id, payload);
        appStore.toast('Tarjeta actualizada', title);
      } else {
        await client.createCard(payload);
        appStore.toast('Tarjeta creada', title);
      }
      setFormOpen(false);
      resource.reload();
      if (selectedId) void loadEvents(selectedId);
    } catch (error) {
      appStore.toast('No se pudo guardar la tarjeta', error instanceof Error ? error.message : '', 'error');
    } finally {
      setBusy(false);
    }
  };

  const removeCard = async (): Promise<void> => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await client.deleteCard(deleteTarget.id);
      if (selectedId === deleteTarget.id) setSelectedId(null);
      appStore.toast('Tarjeta eliminada', deleteTarget.title);
      setDeleteTarget(null);
      resource.reload();
    } catch (error) {
      appStore.toast('No se pudo eliminar', error instanceof Error ? error.message : '', 'error');
    } finally {
      setBusy(false);
    }
  };

  const dispatcherAction = async (
    action: 'start' | 'stop' | 'pause' | 'resume' | 'tick',
    intervalMs?: number,
  ): Promise<void> => {
    setDispatcherBusy(true);
    try {
      const dispatcher = await client.dispatcher(action, intervalMs);
      setBoard((previous) => (previous ? { ...previous, dispatcher } : previous));
    } catch (error) {
      appStore.toast('El dispatcher no respondió', error instanceof Error ? error.message : '', 'error');
    } finally {
      setDispatcherBusy(false);
    }
  };

  const cancelRun = async (card: KanbanCard): Promise<void> => {
    try {
      await client.cancelCard(card.id);
      appStore.toast('Ejecución cancelada', card.title);
      resource.reload();
      void loadEvents(card.id);
    } catch (error) {
      appStore.toast('No se pudo cancelar', error instanceof Error ? error.message : '', 'error');
    }
  };

  const columns = board?.columns?.length ? board.columns : [...COLUMNS];
  const dispatcher = board?.dispatcher;
  const dispatcherState = !dispatcher?.running
    ? 'detenido'
    : dispatcher.paused
      ? 'en pausa'
      : 'activo';
  const activeCard = dispatcher?.active
    ? board?.cards.find((card) => card.id === dispatcher.active)
    : undefined;

  return (
    <div className="view kanban-view">
      <PageHeader
        meta="Espacio"
        title="Kanban"
        description="El dispatcher toma tarjetas listas y las mueve solo. Tú puedes pausarlo cuando quieras."
        actions={
          <Button variant="primary" icon={<Icon name="plus" size={15} />} onClick={() => openCreate('backlog')}>
            Nueva tarjeta
          </Button>
        }
      />

      <div className="kanban-toolbar card">
        <div className="dispatcher-status">
          <span
            className={`dispatcher-dot ${
              !dispatcher?.running ? 'is-off' : dispatcher.paused ? 'is-paused' : 'is-live'
            }`}
            aria-hidden="true"
          />
          <div className="dispatcher-copy">
            <strong>Dispatcher {dispatcherState}</strong>
            <span>
              cada {formatInterval(dispatcher?.intervalMs ?? 60_000)}
              {dispatcher?.ticks !== undefined ? ` · ${dispatcher.ticks} ticks` : ''}
              {activeCard ? ` · trabajando en «${activeCard.title}»` : ' · sin tarjeta activa'}
            </span>
          </div>
        </div>
        <div className="dispatcher-controls">
          <Select
            aria-label="Intervalo del dispatcher"
            value={String(dispatcher?.intervalMs ?? 60_000)}
            onChange={(event) =>
              void dispatcherAction('start', Number(event.target.value))
            }
            title="Cambiar el intervalo reinicia el dispatcher"
            className="interval-select"
          >
            {!INTERVALS.includes(dispatcher?.intervalMs ?? 60_000) ? (
              <option value={dispatcher?.intervalMs}>
                {formatInterval(dispatcher?.intervalMs ?? 60_000)}
              </option>
            ) : null}
            <option value="15000">15 s</option>
            <option value="30000">30 s</option>
            <option value="60000">1 min</option>
            <option value="120000">2 min</option>
            <option value="300000">5 min</option>
          </Select>
          {dispatcher?.running ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                icon={<Icon name={dispatcher.paused ? 'play' : 'pause'} size={13} />}
                loading={dispatcherBusy}
                onClick={() => void dispatcherAction(dispatcher.paused ? 'resume' : 'pause')}
              >
                {dispatcher.paused ? 'Reanudar' : 'Pausar'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<Icon name="stop" size={12} />}
                loading={dispatcherBusy}
                onClick={() => void dispatcherAction('stop')}
              >
                Detener
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="primary"
              icon={<Icon name="play" size={12} />}
              loading={dispatcherBusy}
              onClick={() => void dispatcherAction('start')}
            >
              Iniciar
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            icon={<Icon name="refresh" size={13} />}
            loading={dispatcherBusy}
            disabled={!dispatcher?.running || dispatcher?.paused}
            onClick={() => void dispatcherAction('tick')}
          >
            Tick
          </Button>
        </div>
      </div>

      {resource.loading && !board ? (
        <div className="board board-loading">
          {[0, 1, 2, 3].map((index) => (
            <div className="board-column" key={index}>
              <Skeleton className="skeleton-column-head" />
              <Skeleton className="skeleton-kanban-card" />
              <Skeleton className="skeleton-kanban-card" />
            </div>
          ))}
        </div>
      ) : resource.error && !board ? (
        <ErrorState message={resource.error} onRetry={resource.reload} />
      ) : (
        <div className="board" role="list" aria-label="Tablero Kanban">
          {columns.map((column) => {
            const cards = board?.cards.filter((card) => card.status === column) ?? [];
            return (
              <section
                className="board-column"
                key={column}
                role="listitem"
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                  setDropTarget(column);
                }}
                onDragLeave={(event) => {
                  if (event.currentTarget.contains(event.relatedTarget as Node)) return;
                  setDropTarget((current) => (current === column ? null : current));
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const id = event.dataTransfer.getData('text/plain') || draggingId;
                  setDropTarget(null);
                  setDraggingId(null);
                  if (id) void moveCard(id, column);
                }}
              >
                <header className="column-head">
                  <span className={`column-dot column-dot-${column}`} aria-hidden="true" />
                  <h2>{COLUMN_LABELS[column] ?? column}</h2>
                  <span className="column-count">{cards.length}</span>
                  <IconButton
                    icon={<Icon name="plus" size={14} />}
                    label={`Nueva tarjeta en ${COLUMN_LABELS[column] ?? column}`}
                    size="sm"
                    onClick={() => openCreate(column)}
                  />
                </header>
                <div className={`column-body ${dropTarget === column ? 'is-target' : ''}`.trim()}>
                  {cards.map((card) => {
                    const checklist = checklistOf(card);
                    const done = checklist.filter((item) => item.done).length;
                    return (
                      <article
                        key={card.id}
                        className={`kanban-card card ${draggingId === card.id ? 'is-dragging' : ''}`.trim()}
                        draggable
                        tabIndex={0}
                        role="button"
                        aria-label={`Abrir tarjeta ${card.title}`}
                        onClick={() => setSelectedId(card.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            setSelectedId(card.id);
                          }
                        }}
                        onDragStart={(event) => {
                          event.dataTransfer.setData('text/plain', card.id);
                          event.dataTransfer.effectAllowed = 'move';
                          setDraggingId(card.id);
                        }}
                        onDragEnd={() => {
                          setDraggingId(null);
                          setDropTarget(null);
                        }}
                      >
                        <div className="kanban-card-top">
                          <span className={`priority priority-${card.priority ?? 'medium'}`}>
                            {PRIORITY_LABELS[card.priority ?? 'medium'] ?? card.priority}
                          </span>
                          <div className="kanban-card-labels">
                            {(card.labels ?? []).slice(0, 2).map((label) => (
                              <span className="label-chip" key={label}>
                                {label}
                              </span>
                            ))}
                            {(card.labels ?? []).length > 2 ? (
                              <span className="label-chip label-chip-more">
                                +{(card.labels ?? []).length - 2}
                              </span>
                            ) : null}
                          </div>
                          <span className="kanban-card-grip" aria-hidden="true">
                            <Icon name="drag" size={13} />
                          </span>
                        </div>
                        <h3>{card.title}</h3>
                        {card.description ? <p className="kanban-card-desc">{card.description}</p> : null}
                        {checklist.length > 0 ? (
                          <div className="kanban-checklist">
                            <Progress value={done} max={checklist.length} />
                            <span>
                              {done}/{checklist.length}
                            </span>
                          </div>
                        ) : null}
                        <footer className="kanban-card-foot">
                          {(card.attempts ?? 0) > 0 ? (
                            <span className="card-chip" title="Intentos">
                              <Icon name="refresh" size={11} /> {card.attempts}
                            </span>
                          ) : null}
                          {card.sessionID ? (
                            <span className="card-chip" title={`Sesión ${card.sessionID}`}>
                              <Icon name="chat" size={11} /> {shortId(card.sessionID)}
                            </span>
                          ) : null}
                          <span className="card-chip card-chip-muted">{timeAgo(card.updatedAt)}</span>
                        </footer>
                      </article>
                    );
                  })}
                  {cards.length === 0 ? (
                    <p className="column-empty">{dropTarget === column ? 'Suelta aquí' : 'Sin tarjetas'}</p>
                  ) : null}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {selected ? (
        <>
          <button
            type="button"
            className="drawer-scrim"
            aria-label="Cerrar detalle"
            onClick={() => setSelectedId(null)}
          />
          <aside
            className="card-drawer"
            role="dialog"
            aria-label={`Detalle de ${selected.title}`}
            ref={drawerRef}
            tabIndex={-1}
          >
            <header className="drawer-head">
              <div className="drawer-head-top">
                <span className={`priority priority-${selected.priority ?? 'medium'}`}>
                  {PRIORITY_LABELS[selected.priority ?? 'medium'] ?? selected.priority}
                </span>
                <Badge tone="neutral">{COLUMN_LABELS[selected.status] ?? selected.status}</Badge>
                <IconButton
                  icon={<Icon name="close" size={16} />}
                  label="Cerrar detalle"
                  size="sm"
                  onClick={() => setSelectedId(null)}
                />
              </div>
              <h2>{selected.title}</h2>
              <p className="drawer-id mono">{selected.id}</p>
            </header>
            <div className="drawer-body">
              {selected.description ? (
                <section className="drawer-section">
                  <h3>Descripción</h3>
                  <p>{selected.description}</p>
                </section>
              ) : null}
              {selected.prompt ? (
                <section className="drawer-section">
                  <h3>Prompt</h3>
                  <pre className="drawer-prompt">{selected.prompt}</pre>
                </section>
              ) : null}
              {(selected.labels ?? []).length > 0 ? (
                <section className="drawer-section">
                  <h3>Etiquetas</h3>
                  <div className="drawer-labels">
                    {(selected.labels ?? []).map((label) => (
                      <span className="label-chip" key={label}>
                        {label}
                      </span>
                    ))}
                  </div>
                </section>
              ) : null}
              {checklistOf(selected).length > 0 ? (
                <section className="drawer-section">
                  <h3>Checklist</h3>
                  <ul className="drawer-checklist">
                    {checklistOf(selected).map((item, index) => (
                      <li key={index} className={item.done ? 'is-done' : ''}>
                        <span className={`check-mark ${item.done ? 'is-done' : ''}`.trim()}>
                          {item.done ? <Icon name="check" size={11} /> : null}
                        </span>
                        {item.text}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              <section className="drawer-section">
                <h3>Metadatos</h3>
                <dl className="drawer-meta">
                  <div>
                    <dt>Intentos</dt>
                    <dd>{selected.attempts ?? 0}</dd>
                  </div>
                  <div>
                    <dt>Creada</dt>
                    <dd>{timeAgo(selected.createdAt)}</dd>
                  </div>
                  <div>
                    <dt>Actualizada</dt>
                    <dd>{timeAgo(selected.updatedAt)}</dd>
                  </div>
                  <div>
                    <dt>Sesión</dt>
                    <dd>
                      {selected.sessionID ? (
                        <button
                          type="button"
                          className="link-button"
                          onClick={() => appStore.openSession(selected.sessionID as string)}
                        >
                          {shortId(selected.sessionID)} <Icon name="arrowUpRight" size={11} />
                        </button>
                      ) : (
                        '—'
                      )}
                    </dd>
                  </div>
                </dl>
              </section>
              <section className="drawer-section">
                <div className="drawer-section-head">
                  <h3>Historial</h3>
                  {eventsLoading ? <span className="drawer-loading">cargando…</span> : null}
                </div>
                {events.length === 0 && !eventsLoading ? (
                  <p className="drawer-muted">Sin eventos registrados.</p>
                ) : (
                  <ol className="event-timeline">
                    {events.map((event, index) => (
                      <li key={event.id ?? index}>
                        <span className="event-dot" aria-hidden="true" />
                        <div>
                          <p>{event.message ?? event.type ?? 'Evento'}</p>
                          <span>{timeAgo(event.createdAt)}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>
            <footer className="drawer-foot">
              <Select
                aria-label="Mover tarjeta"
                value={selected.status}
                onChange={(event) => void moveCard(selected.id, event.target.value)}
              >
                {columns.map((column) => (
                  <option key={column} value={column}>
                    Mover a {COLUMN_LABELS[column] ?? column}
                  </option>
                ))}
              </Select>
              <div className="drawer-actions">
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Icon name="stop" size={11} />}
                  onClick={() => void cancelRun(selected)}
                >
                  Cancelar
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Icon name="edit" size={13} />}
                  onClick={() => openEdit(selected)}
                >
                  Editar
                </Button>
                <IconButton
                  icon={<Icon name="trash" size={15} />}
                  label="Eliminar tarjeta"
                  size="sm"
                  onClick={() => setDeleteTarget(selected)}
                />
              </div>
            </footer>
          </aside>
        </>
      ) : null}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editTarget ? 'Editar tarjeta' : 'Nueva tarjeta'}
        description={editTarget ? 'Los cambios se guardan en el servidor.' : 'Entra en la columna elegida.'}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setFormOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void submitForm()}>
              {editTarget ? 'Guardar cambios' : 'Crear tarjeta'}
            </Button>
          </>
        }
      >
        <div className="form-grid">
          <Field label="Título" htmlFor="card-title" className="form-span">
            <Input
              id="card-title"
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
              placeholder="Qué hay que hacer"
            />
          </Field>
          <Field label="Descripción" htmlFor="card-description" className="form-span">
            <Textarea
              id="card-description"
              rows={3}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              placeholder="Contexto breve para quien la retome"
            />
          </Field>
          <Field label="Prompt para el agente" htmlFor="card-prompt" className="form-span">
            <Textarea
              id="card-prompt"
              rows={3}
              value={form.prompt}
              onChange={(event) => setForm({ ...form, prompt: event.target.value })}
              placeholder="Instrucción que recibirá Luna al ejecutar la tarjeta"
            />
          </Field>
          <Field label="Prioridad" htmlFor="card-priority">
            <Select
              id="card-priority"
              value={form.priority}
              onChange={(event) => setForm({ ...form, priority: event.target.value })}
            >
              {Object.entries(PRIORITY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Columna" htmlFor="card-status">
            <Select
              id="card-status"
              value={form.status}
              onChange={(event) => setForm({ ...form, status: event.target.value })}
            >
              {columns.map((column) => (
                <option key={column} value={column}>
                  {COLUMN_LABELS[column] ?? column}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Etiquetas"
            htmlFor="card-labels"
            hint="Separadas por coma"
            className="form-span"
          >
            <Input
              id="card-labels"
              value={form.labels}
              onChange={(event) => setForm({ ...form, labels: event.target.value })}
              placeholder="ui, estabilidad"
            />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="¿Eliminar esta tarjeta?"
        description={deleteTarget ? `«${deleteTarget.title}» saldrá del tablero.` : undefined}
        confirmLabel="Eliminar"
        tone="danger"
        loading={busy}
        onConfirm={() => void removeCard()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
