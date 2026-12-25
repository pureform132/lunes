import { useEffect, useState } from 'react';
import {
  appStore,
  clearThemeOverride,
  useAppStore,
  useClient,
  DEFAULT_SETTINGS,
} from '../store/app-store';
import { useResource } from '../lib/use-resource';
import { APP_TAGLINE, APP_VERSION } from '../lib/constants';
import { formatUptime, hostOf, timeAgo } from '../lib/format';
import { MCP_STATUS_META } from '../lib/mcp';
import {
  Badge,
  Button,
  Field,
  IconButton,
  Input,
  PageHeader,
  Segmented,
  Skeleton,
  Toggle,
} from '../components/ui';
import { Icon, LunaMark } from '../components/Icons';
import '../styles/settings.css';

const THEME_TOKENS = [
  { name: 'Sakura', token: '--sakura', color: 'var(--sakura)', role: 'Acento principal' },
  { name: 'Sakura profundo', token: '--sakura-deep', color: 'var(--sakura-deep)', role: 'Acento presionado' },
  { name: 'Musgo', token: '--moss', color: 'var(--moss)', role: 'Conexión viva' },
  { name: 'Madera', token: '--wood', color: 'var(--wood)', role: 'Tronco del cerezo' },
  { name: 'Dorado', token: '--gold', color: 'var(--gold)', role: 'Conexión pendiente' },
  { name: 'Papel', token: '--paper', color: 'var(--paper)', role: 'Fondo del jardín' },
];

export function SettingsView() {
  const { settings, connection, eventStatus } = useAppStore();
  const client = useClient();
  const [serverUrl, setServerUrl] = useState(settings.serverUrl);
  const [token, setToken] = useState(settings.token);
  const [workdir, setWorkdir] = useState(settings.workdir);
  const [showToken, setShowToken] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reconnectingMcp, setReconnectingMcp] = useState<string | null>(null);
  const [loggingInMcp, setLoggingInMcp] = useState<string | null>(null);
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [newMcp, setNewMcp] = useState('');
  const [addingMcp, setAddingMcp] = useState(false);
  const adiaOperations = useResource((c) => c.adiaOperations(), []);
  const adiaStatus = useResource((c) => c.adiaStatus(), []);
  const mcpResource = useResource((c) => c.mcp(), []);
  const keysResource = useResource((c) => c.apiKeys(), []);

  const mcpServers = mcpResource.data ?? [];
  const apiKeys = keysResource.data ?? [];
  const configuredKeys = apiKeys.filter((entry) => entry.configured).length;

  const saveKey = async (providerID: string): Promise<void> => {
    const value = (keyInputs[providerID] ?? '').trim();
    if (!value) return;
    setSavingKey(providerID);
    try {
      await client.setApiKey(providerID, value);
      setKeyInputs((previous) => ({ ...previous, [providerID]: '' }));
      keysResource.reload();
      appStore.toast('Clave guardada', `${providerID}: se aplica en caliente, sin reiniciar.`);
    } catch (error) {
      appStore.toast('No se pudo guardar la clave', error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const deleteKey = async (providerID: string): Promise<void> => {
    setDeletingKey(providerID);
    try {
      const removed = await client.deleteApiKey(providerID);
      keysResource.reload();
      appStore.toast(removed ? 'Clave eliminada' : 'No había clave guardada', providerID);
    } catch (error) {
      appStore.toast('No se pudo borrar la clave', error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setDeletingKey(null);
    }
  };

  const addMcp = async (): Promise<void> => {
    const input = newMcp.trim();
    if (!input) return;
    setAddingMcp(true);
    try {
      await client.addMcpServer(input);
      setNewMcp('');
      mcpResource.reload();
      appStore.toast('Servidor MCP añadido', input.split(/\s+/)[0] ?? '');
    } catch (error) {
      appStore.toast('No se pudo añadir el MCP', error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setAddingMcp(false);
    }
  };

  const reconnectMcp = async (name: string): Promise<void> => {
    setReconnectingMcp(name);
    try {
      await client.mcpReconnect(name);
      appStore.toast('MCP reconectado', name);
      mcpResource.reload();
    } catch (error) {
      appStore.toast(
        'No se pudo reconectar',
        error instanceof Error ? error.message : String(error),
        'error',
      );
    } finally {
      setReconnectingMcp(null);
    }
  };

  const loginMcp = async (name: string): Promise<void> => {
    setLoggingInMcp(name);
    try {
      const result = await client.mcpLogin(name);
      const opened = window.open(result.authorizationURL, '_blank', 'noopener');
      appStore.toast(
        'Autoriza el acceso en tu navegador',
        opened
          ? `${name}: completa el inicio de sesión del proveedor y esta tarjeta se actualizará sola.`
          : `Abre esta URL: ${result.authorizationURL}`,
      );
      const started = Date.now();
      while (Date.now() - started < 180000) {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        const list = await client.mcp();
        const server = list.find((item) => item.name === name);
        if (server?.status === 'connected') {
          appStore.toast('MCP conectado', name);
          break;
        }
        if (server?.status === 'error') {
          appStore.toast('El inicio de sesión falló', server.error ?? name, 'error');
          break;
        }
      }
      mcpResource.reload();
    } catch (error) {
      appStore.toast(
        'No se pudo iniciar sesión en MCP',
        error instanceof Error ? error.message : String(error),
        'error',
      );
    } finally {
      setLoggingInMcp(null);
    }
  };

  useEffect(() => {
    setServerUrl(settings.serverUrl);
    setToken(settings.token);
    setWorkdir(settings.workdir);
  }, [settings.serverUrl, settings.token, settings.workdir]);

  // El directorio real vive en el servidor (persistido): al montar se lee de ahí.
  useEffect(() => {
    let alive = true;
    void client
      .workdir()
      .then(({ directory }) => {
        if (alive && directory) setWorkdir(directory);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [client]);

  const saveWorkdir = async (): Promise<void> => {
    const target = workdir.trim();
    if (!target) return;
    try {
      const { directory } = await client.setWorkdir(target);
      setWorkdir(directory);
      appStore.saveSettings({ workdir: directory });
    } catch {
      // Ruta inválida: se vuelve al directorio vigente del servidor.
      try {
        const { directory } = await client.workdir();
        if (directory) setWorkdir(directory);
      } catch {
        /* sin conexión */
      }
    }
  };

  let urlError = '';
  try {
    const parsed = new URL(serverUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      urlError = 'Usa http:// o https://';
    }
  } catch {
    urlError = 'Escribe una URL válida, por ejemplo http://127.0.0.1:4096';
  }

  const info = connection.info;
  const phaseLabel =
    connection.phase === 'online'
      ? 'En línea'
      : connection.phase === 'demo'
        ? 'Modo demo'
        : connection.phase === 'connecting'
          ? 'Conectando'
          : 'Sin conexión';

  const saveAndReconnect = async (): Promise<void> => {
    if (urlError) return;
    setSaving(true);
    appStore.saveSettings({
      serverUrl: serverUrl.trim().replace(/\/+$/, ''),
      token: token.trim(),
      workdir: workdir.trim(),
    });
    await appStore.connect();
    setSaving(false);
    appStore.toast('Ajustes guardados', 'Se reintentó la conexión con el servidor.');
  };

  const resetFields = (): void => {
    setServerUrl(DEFAULT_SETTINGS.serverUrl);
    setToken('');
    setWorkdir('');
  };

  return (
    <div className="view settings-view">
      <PageHeader
        meta="Sistema"
        title="Ajustes"
        description="Conexión, apariencia y entorno de este cliente de escritorio."
        actions={
          <Button
            variant="secondary"
            icon={<Icon name="refresh" size={15} />}
            loading={connection.phase === 'connecting'}
            onClick={() => void appStore.connect()}
          >
            Reconectar
          </Button>
        }
      />

      <div className="settings-grid">
        <section className="settings-card card settings-card-connection" aria-labelledby="settings-connection">
          <header className="settings-card-head">
            <span className="settings-icon" aria-hidden="true">
              <Icon name="server" size={18} />
            </span>
            <div>
              <h2 id="settings-connection">Conexión</h2>
              <p>Servidor local de L.U.N.E.S. y autenticación.</p>
            </div>
            <span className={`connection-pill phase-${connection.phase}`}>
              <span className="status-dot" />
              {phaseLabel}
            </span>
          </header>

          <div className="settings-form">
            <Field
              label="URL del servidor"
              htmlFor="settings-url"
              hint={urlError || 'Por defecto: http://127.0.0.1:4096'}
            >
              <Input
                id="settings-url"
                value={serverUrl}
                spellCheck={false}
                autoComplete="off"
                className={urlError ? 'input-invalid' : ''}
                onChange={(event) => setServerUrl(event.target.value)}
                placeholder="http://127.0.0.1:4096"
              />
            </Field>

            <Field
              label="Token de acceso"
              htmlFor="settings-token"
              hint="Opcional. Se envía como cabecera X-Lunes-Token."
            >
              <div className="input-with-action">
                <Input
                  id="settings-token"
                  type={showToken ? 'text' : 'password'}
                  value={token}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => setToken(event.target.value)}
                  placeholder="Sin token"
                />
                <IconButton
                  icon={<Icon name={showToken ? 'eyeOff' : 'eye'} size={15} />}
                  label={showToken ? 'Ocultar token' : 'Mostrar token'}
                  size="sm"
                  onClick={() => setShowToken((value) => !value)}
                />
              </div>
            </Field>

            <div className="inline-warning">
              <Icon name="warning" size={15} />
              <p>
                El token se guarda sin cifrar en el <code>localStorage</code> de este equipo. Úsalo
                sólo en una máquina de confianza.
              </p>
            </div>

            <div className="settings-form-actions">
              <Button variant="ghost" onClick={resetFields}>
                Valores por defecto
              </Button>
              <Button
                variant="primary"
                icon={<Icon name="link" size={14} />}
                loading={saving || connection.phase === 'connecting'}
                disabled={Boolean(urlError)}
                onClick={() => void saveAndReconnect()}
              >
                Guardar y reconectar
              </Button>
            </div>
          </div>

          <div className="connection-details">
            <div>
              <span>Endpoint</span>
              <strong className="mono">{hostOf(settings.serverUrl)}</strong>
            </div>
            <div>
              <span>Latencia</span>
              <strong>{connection.latencyMs !== undefined ? `${connection.latencyMs} ms` : '—'}</strong>
            </div>
            <div>
              <span>Versión del servidor</span>
              <strong>{info?.version ?? connection.health?.version ?? '—'}</strong>
            </div>
            <div>
              <span>Uptime</span>
              <strong>{formatUptime(info?.uptimeMs ?? connection.health?.uptimeMs)}</strong>
            </div>
            <div>
              <span>Stream SSE</span>
              <strong>{eventStatus === 'open' ? 'abierto' : eventStatus === 'reconnecting' ? 'reconectando' : 'inactivo'}</strong>
            </div>
            <div>
              <span>Último error</span>
              <strong className="connection-error">{connection.error ?? 'ninguno'}</strong>
            </div>
          </div>

          {connection.phase === 'demo' ? (
            <div className="inline-info">
              <Icon name="spark" size={14} />
              <p>
                Estás viendo datos de demostración. Todo se puede explorar sin tocar tu workspace;
                configura el servidor arriba para conectar con el real.
              </p>
            </div>
          ) : null}
        </section>

        <section className="settings-card card" aria-labelledby="settings-appearance">
          <header className="settings-card-head">
            <span className="settings-icon" aria-hidden="true">
              <Icon name="spark" size={18} />
            </span>
            <div>
              <h2 id="settings-appearance">Apariencia</h2>
              <p>Jardín japonés retro-terminal: washi de día, ciruela de noche.</p>
            </div>
          </header>

          <div className="theme-modes">
            <Segmented
              value={settings.theme}
              ariaLabel="Tema de la interfaz"
              options={[
                { value: 'light', label: 'Claro' },
                { value: 'dark', label: 'Oscuro' },
                { value: 'system', label: 'Sistema' },
              ]}
              onChange={(theme) => {
                clearThemeOverride();
                appStore.saveSettings({ theme });
              }}
            />
          </div>

          <div className="theme-preview" aria-label="Paleta sakura del jardín">
            {THEME_TOKENS.map((tokenInfo) => (
              <div className="theme-swatch" key={tokenInfo.name}>
                <span
                  className="swatch-color"
                  style={{ background: tokenInfo.color }}
                  aria-hidden="true"
                />
                <span className="swatch-name">{tokenInfo.name}</span>
                <span className="swatch-hex mono">{tokenInfo.token}</span>
                <span className="swatch-role">{tokenInfo.role}</span>
              </div>
            ))}
          </div>
          <p className="theme-note">
            Cerezo en flor, musgo y madera sobre papel washi (claro) o ciruela nocturno (oscuro).
            El bosque de fondo se dibuja en pixel-art y se adapta al tema activo.
          </p>

          <div className="settings-divider" />

          <Toggle
            checked={settings.reducedMotion}
            onChange={(value) => appStore.saveSettings({ reducedMotion: value })}
            label="Reducir movimiento"
            description="Desactiva transiciones, stagger y animaciones decorativas. También se respeta la preferencia del sistema operativo."
          />
        </section>

        <section className="settings-card card" aria-labelledby="settings-environment">
          <header className="settings-card-head">
            <span className="settings-icon" aria-hidden="true">
              <Icon name="folder" size={18} />
            </span>
            <div>
              <h2 id="settings-environment">Entorno</h2>
              <p>Dónde corre este cliente y qué workspace señala.</p>
            </div>
          </header>

          <div className="settings-form">
            <Field
              label="Directorio de trabajo"
              htmlFor="settings-workdir"
              hint="Las sesiones nuevas trabajan aquí. Se guarda en el servidor y sobrevive al cerrar la app. También puedes cambiarlo desde el botón de carpeta de la barra superior."
            >
              <div className="input-with-leading">
                <Icon name="folder" size={15} />
                <Input
                  id="settings-workdir"
                  value={workdir}
                  spellCheck={false}
                  onChange={(event) => setWorkdir(event.target.value)}
                  onBlur={() => void saveWorkdir()}
                  placeholder={info?.directory ?? 'C:/ruta/de/tu/workspace'}
                />
              </div>
            </Field>
          </div>

          <dl className="env-list">
            <div>
              <dt>Plataforma</dt>
              <dd>{info?.platform ? `${info.platform} · ${info.arch ?? ''}` : window.lunes?.platform ?? 'win32'}</dd>
            </div>
            <div>
              <dt>Directorio del servidor</dt>
              <dd className="mono">{info?.directory ?? '—'}</dd>
            </div>
            <div>
              <dt>Proveedor</dt>
              <dd>{info?.provider ?? '—'}</dd>
            </div>
            <div>
              <dt>Modelo activo</dt>
              <dd>{info?.model?.name ?? info?.model?.id ?? '—'}</dd>
            </div>
          </dl>
        </section>

        <section className="settings-card card settings-card-keys" aria-labelledby="settings-keys">
          <header className="settings-card-head">
            <span className="settings-icon" aria-hidden="true">
              <Icon name="key" size={18} />
            </span>
            <div>
              <h2 id="settings-keys">Claves API</h2>
              <p>Guarda las claves de tus proveedores. Se aplican en caliente y nunca se muestran.</p>
            </div>
            <Badge tone={configuredKeys === apiKeys.length && apiKeys.length > 0 ? 'accent' : 'outline'}>
              {configuredKeys} / {apiKeys.length} configuradas
            </Badge>
          </header>

          {keysResource.loading && apiKeys.length === 0 ? (
            <Skeleton className="skeleton-line" />
          ) : keysResource.error && apiKeys.length === 0 ? (
            <div className="mcp-inline-error">
              <Icon name="alertCircle" size={15} />
              <p>{keysResource.error}</p>
              <Button size="sm" variant="secondary" onClick={keysResource.reload}>
                Reintentar
              </Button>
            </div>
          ) : (
            <ul className="api-keys-list">
              {apiKeys.map((entry) => (
                <li className="api-key-row" key={entry.providerID}>
                  <div className="api-key-info">
                    <strong>{entry.providerName}</strong>
                    <span className={`api-key-status ${entry.configured ? 'is-on' : ''}`.trim()}>
                      {entry.configured ? 'configurada' : 'sin clave'}
                    </span>
                    <span className="api-key-source">
                      {entry.source === 'file'
                        ? 'guardada en secrets.json'
                        : entry.source === 'env'
                          ? `variable ${entry.envVar ?? ''}`
                          : `variable ${entry.envVar ?? 'sin definir'}`}
                    </span>
                  </div>
                  <div className="api-key-actions">
                    <Input
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      aria-label={`Clave API de ${entry.providerName}`}
                      value={keyInputs[entry.providerID] ?? ''}
                      onChange={(event) =>
                        setKeyInputs((previous) => ({ ...previous, [entry.providerID]: event.target.value }))
                      }
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') void saveKey(entry.providerID);
                      }}
                      placeholder={entry.configured ? 'Nueva clave (se reemplaza al guardar)' : `Pega ${entry.envVar ?? 'la clave'}`}
                    />
                    <Button
                      size="sm"
                      variant="primary"
                      loading={savingKey === entry.providerID}
                      disabled={!(keyInputs[entry.providerID] ?? '').trim()}
                      onClick={() => void saveKey(entry.providerID)}
                    >
                      Guardar
                    </Button>
                    {entry.source === 'file' ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={deletingKey === entry.providerID}
                        onClick={() => void deleteKey(entry.providerID)}
                      >
                        Borrar
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="settings-muted">
            Las claves se guardan en <code>~/.lunes/secrets.json</code> (solo en este equipo) o se leen
            de las variables de entorno del proveedor. Nunca se muestran en la interfaz ni se escriben en registros.
          </p>
        </section>

        <section className="settings-card card settings-card-mcp" aria-labelledby="settings-mcp">
          <header className="settings-card-head">
            <span className="settings-icon" aria-hidden="true">
              <span className="mcp-head-glyph">❀</span>
            </span>
            <div>
              <h2 id="settings-mcp">MCP</h2>
              <p>Servidores del Model Context Protocol, estado y herramientas expuestas.</p>
            </div>
            <Badge tone="outline">
              {mcpServers.filter((server) => server.status === 'connected').length} /{' '}
              {mcpServers.length} conectados
            </Badge>
          </header>

          {mcpResource.loading && mcpServers.length === 0 ? (
            <div className="mcp-servers">
              <Skeleton className="skeleton-mcp" />
              <Skeleton className="skeleton-mcp" />
              <Skeleton className="skeleton-mcp" />
            </div>
          ) : mcpResource.error && mcpServers.length === 0 ? (
            <div className="mcp-inline-error">
              <Icon name="alertCircle" size={15} />
              <p>{mcpResource.error}</p>
              <Button size="sm" variant="secondary" onClick={mcpResource.reload}>
                Reintentar
              </Button>
            </div>
          ) : mcpServers.length === 0 ? (
            <p className="settings-muted">El servidor no reportó servidores MCP.</p>
          ) : (
            <ul className="mcp-servers">
              {mcpServers.map((server) => {
                const meta = MCP_STATUS_META[server.status];
                const tools = Array.isArray(server.tools) ? server.tools : [];
                const error =
                  server.error ?? (server.status === 'error' ? 'Error de conexión' : undefined);
                return (
                  <li className={`mcp-server mcp-server-${server.status}`} key={server.name}>
                    <span
                      className={`mcp-server-glyph mcp-server-glyph-${server.status}`}
                      aria-hidden="true"
                    >
                      {meta.glyph}
                    </span>
                    <div className="mcp-server-body">
                      <div className="mcp-server-top">
                        <strong className="mcp-server-name">{server.name}</strong>
                        <span className={`mcp-server-status mcp-server-status-${server.status}`}>
                          {meta.label}
                        </span>
                      </div>
                      <div className="mcp-server-meta">
                        <span>
                          {tools.length} {tools.length === 1 ? 'herramienta' : 'herramientas'}
                        </span>
                        {server.lastConnectedAt ? (
                          <>
                            <span className="meta-sep" aria-hidden="true" />
                            <span>última conexión {timeAgo(server.lastConnectedAt)}</span>
                          </>
                        ) : null}
                      </div>
                      {error ? (
                        <p className="mcp-server-error" title={error}>
                          {error}
                        </p>
                      ) : null}
                    </div>
                    <div className="mcp-server-actions">
                      {server.status === 'needs-auth' ? (
                        <Button
                          variant="accent"
                          size="sm"
                          icon={<Icon name="key" size={13} />}
                          loading={loggingInMcp === server.name}
                          onClick={() => void loginMcp(server.name)}
                        >
                          Iniciar sesión
                        </Button>
                      ) : null}
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<Icon name="refresh" size={13} />}
                        loading={reconnectingMcp === server.name}
                        onClick={() => void reconnectMcp(server.name)}
                      >
                        Reconectar
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mcp-add-row">
            <Input
              value={newMcp}
              spellCheck={false}
              aria-label="Añadir servidor MCP"
              placeholder="nombre URL o comando · ej: docs https://mcp.ejemplo.com/mcp"
              onChange={(event) => setNewMcp(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void addMcp();
              }}
            />
            <Button
              size="sm"
              variant="secondary"
              icon={<Icon name="plus" size={13} />}
              loading={addingMcp}
              disabled={!newMcp.trim()}
              onClick={() => void addMcp()}
            >
              Añadir MCP
            </Button>
          </div>
        </section>

        <section className="settings-card card" aria-labelledby="settings-adia">
          <header className="settings-card-head">
            <span className="settings-icon" aria-hidden="true">
              <Icon name="zap" size={18} />
            </span>
            <div>
              <h2 id="settings-adia">Automatización ADIA</h2>
              <p>Operaciones que el servidor expone para tareas repetibles.</p>
            </div>
            <Badge tone={adiaStatus.data?.available ? 'accent' : 'neutral'} dot>
              {adiaStatus.data?.available ? 'disponible' : 'sin estado'}
            </Badge>
          </header>
          {adiaOperations.loading ? (
            <Skeleton className="skeleton-line" />
          ) : (adiaOperations.data ?? []).length === 0 ? (
            <p className="settings-muted">No hay operaciones ADIA declaradas.</p>
          ) : (
            <ul className="adia-list">
              {(adiaOperations.data ?? []).map((operation) => (
                <li key={operation.name}>
                  <span className="adia-name">
                    <Icon name="zap" size={12} />
                    {operation.name}
                  </span>
                  <span>{operation.description ?? 'Sin descripción'}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="settings-card card settings-card-about" aria-labelledby="settings-about">
          <div className="about-mark" aria-hidden="true">
            <LunaMark size={30} />
          </div>
          <div className="about-copy">
            <h2 id="settings-about">L.U.N.E.S.</h2>
            <p>{APP_TAGLINE}</p>
            <div className="about-meta">
              <Badge tone="neutral">cliente v{APP_VERSION}</Badge>
              <Badge tone="outline">servidor {info?.version ?? '—'}</Badge>
              <Badge tone="accent" dot>
                {connection.phase === 'demo' ? 'demo' : 'local'}
              </Badge>
            </div>
            <p className="about-note">
              Sin telemetría. El cliente habla sólo con el servidor que configures en este equipo.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
