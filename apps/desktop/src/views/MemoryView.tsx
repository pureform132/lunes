import { useEffect, useRef, useState } from 'react';
import { appStore, useClient } from '../store/app-store';
import { useResource } from '../lib/use-resource';
import type { MemoryEntry } from '../lib/types';
import {
  compactNumber,
  downloadJSON,
  estimateTokens,
  fileToJSON,
  timeAgo,
} from '../lib/format';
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
  Segmented,
  Skeleton,
  Textarea,
} from '../components/ui';
import { Icon, LunaMark } from '../components/Icons';
import '../styles/memory.css';

interface MemoryForm {
  kind: 'soul' | 'memory';
  section: string;
  content: string;
  importance: number;
}

const EMPTY_FORM: MemoryForm = {
  kind: 'memory',
  section: 'Proyecto',
  content: '',
  importance: 0.7,
};

function tokensOf(entry: MemoryEntry): number {
  return entry.tokens ?? estimateTokens(entry.content);
}

function MemoryRow({
  entry,
  onEdit,
  onDelete,
}: {
  entry: MemoryEntry;
  onEdit: (entry: MemoryEntry) => void;
  onDelete: (entry: MemoryEntry) => void;
}) {
  const importance = Math.max(0, Math.min(1, entry.importance ?? 0.5));
  return (
    <article className="memory-entry">
      <div className="memory-entry-top">
        <span className="section-chip">{entry.section ?? 'General'}</span>
        <span className="importance" title={`Importancia ${Math.round(importance * 100)}%`}>
          {[0, 1, 2, 3, 4].map((index) => (
            <span
              key={index}
              className={`importance-dot ${index < Math.round(importance * 5) ? 'is-on' : ''}`.trim()}
            />
          ))}
        </span>
        <span className="memory-entry-time">{timeAgo(entry.createdAt)}</span>
      </div>
      <p className="memory-entry-content">{entry.content}</p>
      <div className="memory-entry-foot">
        <span>{tokensOf(entry)} tokens</span>
        <div className="memory-entry-actions">
          <IconButton
            icon={<Icon name="edit" size={14} />}
            label="Editar entrada"
            size="sm"
            onClick={() => onEdit(entry)}
          />
          <IconButton
            icon={<Icon name="trash" size={14} />}
            label="Eliminar entrada"
            size="sm"
            onClick={() => onDelete(entry)}
          />
        </div>
      </div>
    </article>
  );
}

export function MemoryView() {
  const client = useClient();
  const resource = useResource((c) => c.memory(), []);
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [query, setQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<MemoryEntry | null>(null);
  const [form, setForm] = useState<MemoryForm>(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<MemoryEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (resource.data) setEntries(resource.data);
  }, [resource.data]);

  const needle = query.trim().toLowerCase();
  const matches = (entry: MemoryEntry): boolean =>
    !needle ||
    entry.content.toLowerCase().includes(needle) ||
    (entry.section ?? '').toLowerCase().includes(needle);

  const soulEntries = entries.filter((entry) => entry.kind === 'soul' && matches(entry));
  const memoryEntries = entries.filter((entry) => entry.kind !== 'soul' && matches(entry));
  const soulTokens = entries
    .filter((entry) => entry.kind === 'soul')
    .reduce((sum, entry) => sum + tokensOf(entry), 0);
  const memoryTokens = entries
    .filter((entry) => entry.kind !== 'soul')
    .reduce((sum, entry) => sum + tokensOf(entry), 0);

  const openCreate = (kind: 'soul' | 'memory'): void => {
    setEditTarget(null);
    setForm({
      ...EMPTY_FORM,
      kind,
      section: kind === 'soul' ? 'Identidad' : 'Proyecto',
    });
    setFormOpen(true);
  };

  const openEdit = (entry: MemoryEntry): void => {
    setEditTarget(entry);
    setForm({
      kind: entry.kind === 'soul' ? 'soul' : 'memory',
      section: entry.section ?? (entry.kind === 'soul' ? 'Identidad' : 'Proyecto'),
      content: entry.content,
      importance: entry.importance ?? 0.5,
    });
    setFormOpen(true);
  };

  const submit = async (): Promise<void> => {
    const content = form.content.trim();
    if (!content) return;
    setBusy(true);
    try {
      await client.addMemory({
        content,
        section: form.section.trim() || (form.kind === 'soul' ? 'Identidad' : 'Proyecto'),
        kind: form.kind,
        importance: form.importance,
      });
      if (editTarget) {
        await client.deleteMemory(editTarget.id);
        appStore.toast('Entrada actualizada', 'Se creó una versión nueva y se retiró la anterior.');
      } else {
        appStore.toast('Entrada guardada', form.kind === 'soul' ? 'Alma' : 'Memoria');
      }
      setFormOpen(false);
      resource.reload();
    } catch (error) {
      appStore.toast('No se pudo guardar', error instanceof Error ? error.message : '', 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (): Promise<void> => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await client.deleteMemory(deleteTarget.id);
      setEntries((previous) => previous.filter((entry) => entry.id !== deleteTarget.id));
      appStore.toast('Entrada eliminada');
      setDeleteTarget(null);
    } catch (error) {
      appStore.toast('No se pudo eliminar', error instanceof Error ? error.message : '', 'error');
    } finally {
      setBusy(false);
    }
  };

  const exportMemory = async (): Promise<void> => {
    try {
      const payload = await client.exportMemory();
      downloadJSON('lunes-memoria.json', payload);
    } catch (error) {
      appStore.toast('No se pudo exportar', error instanceof Error ? error.message : '', 'error');
    }
  };

  const importFile = async (file: File): Promise<void> => {
    try {
      const payload = await fileToJSON(file);
      const result = (await client.importMemory(payload)) as { imported?: number } | undefined;
      appStore.toast(
        'Memoria importada',
        result?.imported !== undefined ? `${result.imported} entradas nuevas` : undefined,
      );
      resource.reload();
    } catch (error) {
      appStore.toast('Importación fallida', error instanceof Error ? error.message : '', 'error');
    }
  };

  const renderPanel = (
    kind: 'soul' | 'memory',
    title: string,
    subtitle: string,
    list: MemoryEntry[],
    tokens: number,
  ) => (
    <section className={`memory-panel card memory-panel-${kind}`} aria-label={title}>
      <header className="memory-panel-head">
        <span className="memory-panel-icon" aria-hidden="true">
          {kind === 'soul' ? <LunaMark size={20} /> : <Icon name="book" size={19} />}
        </span>
        <div className="memory-panel-copy">
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        <span className="memory-count">{list.length}</span>
        <Badge tone="outline">{compactNumber(tokens)} tok</Badge>
      </header>
      <div className="memory-list">
        {resource.loading && entries.length === 0 ? (
          <>
            <Skeleton className="skeleton-memory" />
            <Skeleton className="skeleton-memory" />
          </>
        ) : list.length === 0 ? (
          <div className="memory-empty">
            <p>
              {entries.length === 0
                ? 'Sin entradas todavía.'
                : needle
                  ? 'Nada coincide con la búsqueda.'
                  : 'Este panel está vacío.'}
            </p>
            {!needle ? (
              <Button
                size="sm"
                variant="secondary"
                icon={<Icon name="plus" size={13} />}
                onClick={() => openCreate(kind)}
              >
                Añadir
              </Button>
            ) : null}
          </div>
        ) : (
          list.map((entry) => (
            <MemoryRow key={entry.id} entry={entry} onEdit={openEdit} onDelete={setDeleteTarget} />
          ))
        )}
      </div>
    </section>
  );

  return (
    <div className="view memory-view">
      <PageHeader
        meta="Espacio"
        title="Memoria"
        description="Lo que Luna recuerda entre sesiones: su alma y el contexto del proyecto."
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
              variant="secondary"
              icon={<Icon name="download" size={15} />}
              onClick={() => void exportMemory()}
            >
              Exportar
            </Button>
            <Button
              variant="primary"
              icon={<Icon name="plus" size={15} />}
              onClick={() => openCreate('memory')}
            >
              Nueva entrada
            </Button>
            <input
              ref={importRef}
              type="file"
              accept="application/json,.json"
              hidden
              aria-label="Importar memoria JSON"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importFile(file);
                event.target.value = '';
              }}
            />
          </>
        }
      />

      <div className="memory-toolbar">
        <label className="search-field">
          <Icon name="search" size={15} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar en Alma y Memoria"
            aria-label="Buscar en memoria"
          />
        </label>
        <span className="memory-total">
          ~{compactNumber(soulTokens + memoryTokens)} tokens en {entries.length} entradas
        </span>
      </div>

      {resource.error && entries.length === 0 ? (
        <ErrorState message={resource.error} onRetry={resource.reload} />
      ) : (
        <div className="memory-layout">
          {renderPanel('soul', 'Alma', 'soul.md · identidad y principios', soulEntries, soulTokens)}
          {renderPanel(
            'memory',
            'Memoria',
            'contexto, decisiones y preferencias',
            memoryEntries,
            memoryTokens,
          )}
        </div>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editTarget ? 'Editar entrada' : 'Nueva entrada'}
        description={
          editTarget
            ? 'El servidor no expone edición: se guarda una entrada nueva y se retira la anterior.'
            : 'Una idea por entrada. Lo que cambia seguido no va al Alma.'
        }
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setFormOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void submit()}>
              {editTarget ? 'Guardar como nueva' : 'Guardar entrada'}
            </Button>
          </>
        }
      >
        <div className="memory-form">
          <Field label="Capa">
            <Segmented
              value={form.kind}
              onChange={(value) =>
                setForm({
                  ...form,
                  kind: value,
                  section: value === 'soul' ? 'Identidad' : 'Proyecto',
                })
              }
              ariaLabel="Capa de memoria"
              options={[
                { value: 'soul', label: 'Alma' },
                { value: 'memory', label: 'Memoria' },
              ]}
            />
          </Field>
          <div className="form-grid">
            <Field label="Sección" htmlFor="memory-section">
              <Input
                id="memory-section"
                value={form.section}
                onChange={(event) => setForm({ ...form, section: event.target.value })}
                placeholder={form.kind === 'soul' ? 'Identidad' : 'Proyecto'}
              />
            </Field>
            <Field
              label={`Importancia · ${Math.round(form.importance * 100)}%`}
              htmlFor="memory-importance"
            >
              <input
                id="memory-importance"
                className="range"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={form.importance}
                onChange={(event) => setForm({ ...form, importance: Number(event.target.value) })}
              />
            </Field>
          </div>
          <Field
            label="Contenido"
            htmlFor="memory-content"
            hint={`~${estimateTokens(form.content)} tokens · ${form.content.length} caracteres`}
          >
            <Textarea
              id="memory-content"
              rows={6}
              value={form.content}
              onChange={(event) => setForm({ ...form, content: event.target.value })}
              placeholder="Qué debe recordar Luna y por qué importa"
            />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="¿Eliminar esta entrada?"
        description={deleteTarget ? `«${deleteTarget.content.slice(0, 120)}…»` : undefined}
        confirmLabel="Eliminar"
        tone="danger"
        loading={busy}
        onConfirm={() => void remove()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
