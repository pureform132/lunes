import type { CSSProperties } from 'react';
import { useAppStore, useClient, appStore } from '../store/app-store';
import { useResource } from '../lib/use-resource';
import type { ModelInfo, Provider } from '../lib/types';
import { compactNumber } from '../lib/format';
import { MCP_STATUS_META } from '../lib/mcp';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  IconButton,
  PageHeader,
  Skeleton,
} from '../components/ui';
import { Icon } from '../components/Icons';
import '../styles/models.css';

function contextLabel(value?: number): string {
  if (!value) return '—';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1)}M`;
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
}

function modelCapabilities(model: ModelInfo): { tools: boolean; reasoning: boolean; vision: boolean } {
  const caps = (model.capabilities ?? {}) as Record<string, unknown>;
  return {
    tools: model.supportsTools ?? Boolean(caps.tools ?? caps.toolCall ?? caps.tool_call),
    reasoning: model.supportsReasoning ?? Boolean(caps.reasoning),
    vision: model.supportsVision ?? Boolean(caps.vision ?? caps.image),
  };
}

function providerEnv(provider: Provider): string[] {
  if (Array.isArray(provider.env)) return provider.env.map(String);
  if (typeof provider.apiKeyEnv === 'string') return [provider.apiKeyEnv];
  return [];
}

function providerModelCount(provider: Provider): number | string {
  if (Array.isArray(provider.models)) return provider.models.length;
  if (typeof provider.models === 'number') return provider.models;
  return '—';
}

export function ModelsView() {
  const client = useClient();
  const { connection } = useAppStore();
  const providersResource = useResource((c) => c.providers(), []);
  const modelsResource = useResource((c) => c.allModels(), []);
  const mcpResource = useResource((c) => c.mcp(), []);

  const info = connection.info;
  const providers = providersResource.data ?? [];
  const models = modelsResource.data ?? [];
  const mcpServers = mcpResource.data ?? [];
  const activeProviderID = info?.provider ?? models.find((model) => model.active)?.providerID;
  const activeId = info?.model?.id ?? models.find((model) => model.active)?.id;
  const activeModel =
    models.find((model) => model.providerID === activeProviderID && model.id === activeId) ??
    models.find((model) => model.active);

  const refreshAll = (): void => {
    providersResource.reload();
    modelsResource.reload();
    mcpResource.reload();
  };

  const activateModel = async (providerID: string, modelID: string): Promise<void> => {
    try {
      const model = await client.setModel(providerID, modelID);
      appStore.toast('Modelo activo', `${model.name ?? model.id} (${providerID})`);
      refreshAll();
    } catch (error) {
      appStore.toast('No se pudo cambiar el modelo', error instanceof Error ? error.message : '', 'error');
    }
  };

  const reconnect = async (name: string): Promise<void> => {
    try {
      await client.reconnectMcp(name);
      appStore.toast('MCP reconectado', name);
      mcpResource.reload();
    } catch (error) {
      appStore.toast('No se pudo reconectar', error instanceof Error ? error.message : '', 'error');
    }
  };

  return (
    <div className="view models-view">
      <PageHeader
        meta="Sistema"
        title="Modelos"
        description="Proveedores, modelos y conexiones que el servidor local tiene a mano."
        actions={
          <Button
            variant="secondary"
            icon={<Icon name="refresh" size={15} />}
            onClick={refreshAll}
          >
            Actualizar
          </Button>
        }
      />

      <section className="model-hero card">
        <div className="model-hero-main">
          <span className="model-hero-icon" aria-hidden="true">
            <Icon name="models" size={22} />
          </span>
          <div>
            <p className="eyebrow">Modelo activo</p>
            <h2>{activeModel?.name ?? info?.model?.name ?? activeId ?? 'Modelo del servidor'}</h2>
            <p className="model-hero-meta">
              <span>{info?.provider ?? activeModel?.provider ?? 'Proveedor local'}</span>
              <span className="meta-sep" />
              <span>{activeId ?? 'sin id'}</span>
              <span className="meta-sep" />
              <span>
                contexto {contextLabel(info?.model?.contextWindow ?? activeModel?.contextWindow)}
              </span>
            </p>
          </div>
        </div>
        <div className="model-hero-stats">
          <div>
            <span>Modelos</span>
            <strong>{models.length || (typeof info?.models === 'number' ? info.models : '—')}</strong>
          </div>
          <div>
            <span>Proveedores</span>
            <strong>{providers.length}</strong>
          </div>
          <div>
            <span>MCP</span>
            <strong>{mcpServers.filter((server) => server.status === 'connected').length}</strong>
          </div>
        </div>
      </section>

      <section className="models-section" aria-labelledby="providers-title">
        <div className="section-head">
          <div>
            <h2 id="providers-title">Proveedores</h2>
            <p>El estado de cada conexión y la variable de entorno que la habilita.</p>
          </div>
          <Badge tone="outline">{providers.length} configurados</Badge>
        </div>
        {providersResource.loading && providers.length === 0 ? (
          <div className="provider-grid">
            <Skeleton className="skeleton-provider" />
            <Skeleton className="skeleton-provider" />
            <Skeleton className="skeleton-provider" />
          </div>
        ) : providersResource.error && providers.length === 0 ? (
          <ErrorState message={providersResource.error} onRetry={providersResource.reload} />
        ) : providers.length === 0 ? (
          <EmptyState
            icon="server"
            title="Sin proveedores"
            description="El servidor no reportó proveedores configurados."
          />
        ) : (
          <div className="provider-grid">
            {providers.map((provider, index) => {
              const providerName = provider.name || provider.id || 'Proveedor';
              const initial =
                providerName.trim().split(/\s+/).slice(-1)[0]?.charAt(0).toUpperCase() || 'L';
              const connected =
                provider.configured === true ||
                provider.status === 'connected' ||
                provider.status === 'ready';
              const env = providerEnv(provider);
              return (
                <article
                  className="provider-card card"
                  key={provider.id ?? providerName}
                  style={{ '--i': index } as CSSProperties}
                >
                  <header className="provider-head">
                    <span className="provider-mark" aria-hidden="true">
                      {initial}
                    </span>
                    <div className="provider-title">
                      <h3>{providerName}</h3>
                      <span className={`provider-status ${connected ? 'is-on' : ''}`.trim()}>
                        <span className="status-dot" />
                        {connected ? 'Conectado' : 'Falta API key'}
                      </span>
                    </div>
                    <span className="provider-count">{providerModelCount(provider)}</span>
                  </header>
                  <div className="provider-env">
                    {env.length === 0 ? (
                      <span className="env-chip env-chip-empty">sin variable declarada</span>
                    ) : (
                      env.map((name) => (
                        <span className="env-chip" key={name} title="Nombre de la variable, nunca su valor">
                          <Icon name="key" size={11} /> {name}
                        </span>
                      ))
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="models-section" aria-labelledby="models-title">
        <div className="section-head">
          <div>
            <h2 id="models-title">Catálogo de modelos</h2>
            <p>Contexto, límite de salida y capacidades declaradas por el servidor.</p>
          </div>
          <Badge tone="outline">{models.length} modelos</Badge>
        </div>
        {modelsResource.loading && models.length === 0 ? (
          <div className="model-grid">
            <Skeleton className="skeleton-model" />
            <Skeleton className="skeleton-model" />
            <Skeleton className="skeleton-model" />
            <Skeleton className="skeleton-model" />
          </div>
        ) : modelsResource.error && models.length === 0 ? (
          <ErrorState message={modelsResource.error} onRetry={modelsResource.reload} />
        ) : models.length === 0 ? (
          <EmptyState
            icon="cpu"
            title="Sin modelos"
            description="El servidor no expuso modelos en /api/models."
          />
        ) : (
          <div className="model-grid">
            {models.map((model, index) => {
              const caps = modelCapabilities(model);
              const providerID = String(model.providerID ?? '');
              const isActive =
                model.active === true ||
                (model.id === activeId && (!activeProviderID || providerID === activeProviderID));
              return (
                <article
                  className={`model-card card ${isActive ? 'is-active' : ''}`.trim()}
                  key={`${providerID}:${model.id}`}
                  style={{ '--i': index } as CSSProperties}
                >
                  <header className="model-card-head">
                    <div>
                      <h3>{model.name ?? model.id}</h3>
                      <p className="mono">{model.id}</p>
                    </div>
                    {isActive ? (
                      <Badge tone="accent" dot>activo</Badge>
                    ) : (
                      <Button size="sm" variant="secondary" onClick={() => void activateModel(providerID, model.id)}>
                        Activar
                      </Button>
                    )}
                  </header>
                  <p className="model-provider">{model.providerName ?? model.provider ?? 'Proveedor local'}</p>
                  <div className="model-specs">
                    <div>
                      <span>Contexto</span>
                      <strong>{contextLabel(model.contextWindow)}</strong>
                    </div>
                    <div>
                      <span>Salida máx.</span>
                      <strong>{model.maxOutput ? compactNumber(model.maxOutput) : '—'}</strong>
                    </div>
                  </div>
                  <div className="model-caps">
                    <span className={`cap ${caps.tools ? 'is-on' : ''}`.trim()}>
                      <Icon name="tool" size={11} /> Herramientas
                    </span>
                    <span className={`cap ${caps.reasoning ? 'is-on' : ''}`.trim()}>
                      <Icon name="spark" size={11} /> Razonamiento
                    </span>
                    <span className={`cap ${caps.vision ? 'is-on' : ''}`.trim()}>
                      <Icon name="eye" size={11} /> Visión
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="models-section" aria-labelledby="mcp-title">
        <div className="section-head">
          <div>
            <h2 id="mcp-title">Servidores MCP</h2>
            <p>Herramientas externas conectadas al agente. Reconectar no reinicia la app.</p>
          </div>
          <Badge tone="outline">{mcpServers.length} servidores</Badge>
        </div>
        {mcpResource.loading && mcpServers.length === 0 ? (
          <div className="mcp-list card">
            <div className="mcp-row">
              <Skeleton className="skeleton-line" />
            </div>
            <div className="mcp-row">
              <Skeleton className="skeleton-line" />
            </div>
          </div>
        ) : mcpResource.error && mcpServers.length === 0 ? (
          <ErrorState message={mcpResource.error} onRetry={mcpResource.reload} />
        ) : mcpServers.length === 0 ? (
          <EmptyState
            icon="link"
            title="Sin servidores MCP"
            description="El servidor no reportó conexiones MCP."
          />
        ) : (
          <div className="mcp-list card">
            {mcpServers.map((server) => {
              const name = server.name || 'servidor';
              const meta = MCP_STATUS_META[server.status];
              return (
                <div className="mcp-row" key={name}>
                  <span
                    className={`mcp-glyph mcp-glyph-${server.status}`}
                    aria-hidden="true"
                  >
                    {meta.glyph}
                  </span>
                  <div className="mcp-copy">
                    <strong>{name}</strong>
                    <span>
                      {meta.label} · {server.tools.length}{' '}
                      {server.tools.length === 1 ? 'herramienta' : 'herramientas'}
                    </span>
                  </div>
                  <IconButton
                    icon={<Icon name="refresh" size={14} />}
                    label={`Reconectar ${name}`}
                    size="sm"
                    onClick={() => void reconnect(name)}
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>

      <p className="models-note">
        <Icon name="lock" size={13} />
        Las claves de API nunca salen del servidor: esta vista sólo muestra el nombre de la variable
        de entorno.
      </p>
    </div>
  );
}
