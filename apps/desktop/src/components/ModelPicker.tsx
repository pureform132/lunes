import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTokenCount } from '../lib/format';
import type { ModelInfo } from '../lib/types';
import { Icon } from './Icons';
import { Spinner } from './ui';

export interface ModelPickerProps {
  models: ModelInfo[];
  activeProviderID?: string;
  activeModelID?: string;
  loading?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (providerID: string, modelID: string) => void | Promise<void>;
  onRefresh?: () => void;
}

interface ProviderGroup {
  providerID: string;
  providerName: string;
  items: ModelInfo[];
}

/** Models grouped by provider, in the same order the server lists providers (same as the TUI). */
export function groupModelsByProvider(models: ModelInfo[], query = ''): ProviderGroup[] {
  const needle = query.trim().toLowerCase();
  const groups = new Map<string, ProviderGroup>();
  for (const model of models) {
    const providerID = String(model.providerID ?? model.provider ?? 'local');
    const providerName = String(model.providerName ?? model.provider ?? providerID);
    const haystack = `${model.name ?? ''} ${model.id} ${providerName} ${providerID}`.toLowerCase();
    if (needle && !haystack.includes(needle)) continue;
    let group = groups.get(providerID);
    if (!group) {
      group = { providerID, providerName, items: [] };
      groups.set(providerID, group);
    }
    group.items.push(model);
  }
  return [...groups.values()];
}

export function ModelPicker({
  models,
  activeProviderID,
  activeModelID,
  loading = false,
  open,
  onOpenChange,
  onSelect,
  onRefresh,
}: ModelPickerProps) {
  const [query, setQuery] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const active =
    models.find((model) => model.providerID === activeProviderID && model.id === activeModelID) ??
    models.find((model) => model.active);
  const activeName = active ? active.providerName ?? active.provider ?? active.providerID ?? '' : '';
  const activeModelName = active?.name ?? active?.id ?? activeModelID ?? 'modelo del servidor';

  const groups = useMemo(() => groupModelsByProvider(models, query), [models, query]);
  const providerCount = useMemo(() => new Set(models.map((model) => String(model.providerID ?? model.provider ?? 'local'))).size, [models]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setBusyKey(null);
      return;
    }
    const timer = window.setTimeout(() => searchRef.current?.focus(), 30);
    const onDocMouseDown = (event: MouseEvent): void => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) onOpenChange(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onOpenChange(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onOpenChange]);

  const choose = async (model: ModelInfo): Promise<void> => {
    const providerID = String(model.providerID ?? model.provider ?? 'local');
    const key = `${providerID}:${model.id}`;
    setBusyKey(key);
    try {
      await onSelect(providerID, model.id);
      onOpenChange(false);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className={`model-picker ${open ? 'is-open' : ''}`.trim()} ref={wrapRef}>
      <button
        type="button"
        className="model-picker-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Seleccionar modelo · actual: ${activeName ? `${activeName} ${activeModelName}` : activeModelName}`}
        title="Seleccionar modelo (agrupado por proveedor)"
        onClick={() => onOpenChange(!open)}
      >
        <span className="model-picker-glyph" aria-hidden="true">
          ✦
        </span>
        <span className="model-picker-current">
          {activeName ? <span className="model-picker-provider">{activeName}</span> : null}
          <span className="model-picker-name">{activeModelName}</span>
        </span>
        <Icon name="chevronDown" size={13} className="model-picker-chevron" />
      </button>

      {open ? (
        <div className="model-picker-popover" role="listbox" aria-label="Modelos agrupados por proveedor">
          <div className="model-picker-search">
            <Icon name="search" size={13} />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar modelo o proveedor…"
              aria-label="Buscar modelo"
            />
            {query ? (
              <button type="button" className="model-picker-search-clear" aria-label="Limpiar búsqueda" onClick={() => setQuery('')}>
                <Icon name="close" size={11} />
              </button>
            ) : null}
          </div>
          <div className="model-picker-list">
            {loading && models.length === 0 ? (
              <p className="model-picker-empty">
                <Spinner size={12} /> Cargando modelos…
              </p>
            ) : groups.length === 0 ? (
              <p className="model-picker-empty">
                {models.length === 0 ? 'El servidor no devolvió modelos.' : `Ningún modelo coincide con «${query}».`}
              </p>
            ) : (
              groups.map((group) => (
                <div className="model-picker-group" key={group.providerID} role="group" aria-label={group.providerName}>
                  <div className="model-picker-group-head">
                    <span className="model-picker-group-name">
                      <span aria-hidden="true">❀</span> {group.providerName}
                    </span>
                    <span className="model-picker-group-count">{group.items.length}</span>
                  </div>
                  {group.items.map((model) => {
                    const isActive =
                      activeProviderID && activeModelID
                        ? model.providerID === activeProviderID && model.id === activeModelID
                        : Boolean(model.active);
                    const key = `${group.providerID}:${model.id}`;
                    return (
                      <button
                        key={key}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        className={`model-option ${isActive ? 'is-active' : ''}`.trim()}
                        onClick={() => void choose(model)}
                        disabled={busyKey !== null}
                      >
                        <span className="model-option-check" aria-hidden="true">
                          {busyKey === key ? <Spinner size={10} /> : isActive ? '❀' : '○'}
                        </span>
                        <span className="model-option-copy">
                          <span className="model-option-name">{model.name ?? model.id}</span>
                          <span className="model-option-id">{model.id}</span>
                        </span>
                        <span className="model-option-meta">
                          {model.contextWindow ? `${formatTokenCount(model.contextWindow)} ctx` : ''}
                          {model.supportsReasoning ? ' · razona' : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
          <div className="model-picker-foot">
            <span>
              {models.length} modelos · {providerCount} proveedores
            </span>
            {onRefresh ? (
              <button type="button" className="model-picker-refresh" onClick={onRefresh}>
                <Icon name="refresh" size={12} /> Actualizar
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
