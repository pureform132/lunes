import { useEffect, useState } from 'react';
import { appStore, clearThemeOverride, resolveTheme, useAppStore } from '../store/app-store';
import { Icon } from './Icons';
import type { ViewId } from '../lib/types';

const VIEW_TITLES: Record<ViewId, string> = {
  chat: 'Chat',
  sessions: 'Sesiones',
  kanban: 'Kanban',
  memory: 'Memoria',
  skills: 'Skills',
  models: 'Modelos',
  permissions: 'Permisos',
  settings: 'Ajustes',
};

export function TitleBar() {
  const { view, connection, eventStatus, settings, client } = useAppStore();
  const [maximized, setMaximized] = useState(false);
  const [workdirPath, setWorkdirPath] = useState<string>(() => {
    try {
      return localStorage.getItem('lunes.workdir') ?? '';
    } catch {
      return '';
    }
  });
  const bridge = window.lunes;

  useEffect(() => {
    if (!bridge) return;
    void bridge.window.isMaximized().then(setMaximized);
    return bridge.window.onMaximizedChange(setMaximized);
  }, [bridge]);

  // Directorio de trabajo real del servidor (persistido: sobrevive al cerrar la app).
  useEffect(() => {
    let alive = true;
    void client
      .workdir()
      .then(({ directory }) => {
        if (alive && directory) {
          setWorkdirPath(directory);
          try {
            localStorage.setItem('lunes.workdir', directory);
          } catch {
            /* sin almacenamiento local */
          }
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [client]);

  const workdirName = workdirPath ? (workdirPath.split(/[\\/]/).filter(Boolean).pop() ?? workdirPath) : 'Directorio';

  const chooseWorkdir = async (): Promise<void> => {
    let target: string | null = null;
    if (bridge?.dialog?.pickDirectory) {
      target = await bridge.dialog.pickDirectory();
    } else if (typeof window.prompt === 'function') {
      target = window.prompt('Directorio de trabajo (ruta):', workdirPath);
    }
    if (!target) return;
    try {
      const { directory } = await client.setWorkdir(target);
      setWorkdirPath(directory);
      try {
        localStorage.setItem('lunes.workdir', directory);
      } catch {
        /* sin almacenamiento local */
      }
    } catch {
      /* ruta inválida: se conserva la anterior */
    }
  };

  const statusLabel =
    connection.phase === 'demo'
      ? 'Modo demo'
      : connection.phase === 'online'
        ? eventStatus === 'open'
          ? 'En vivo'
          : eventStatus === 'reconnecting'
            ? 'Reconectando'
            : 'Conectado'
        : connection.phase === 'connecting'
          ? 'Conectando'
          : 'Sin conexión';

  const statusTone =
    connection.phase === 'demo'
      ? 'is-demo'
      : connection.phase === 'online'
        ? eventStatus === 'reconnecting'
          ? 'is-pending'
          : 'is-live'
        : connection.phase === 'connecting'
          ? 'is-pending'
          : 'is-off';

  const resolvedTheme = resolveTheme(settings.theme);
  const nextTheme = resolvedTheme === 'dark' ? 'light' : 'dark';

  return (
    <header className="titlebar">
      <div
        className="titlebar-drag"
        onDoubleClick={() => {
          void bridge?.window.maximize();
        }}
      >
        <span className="titlebar-brand">
          <span className="titlebar-brand-glyph" aria-hidden="true">
            ❀
          </span>{' '}
          <span className="titlebar-brand-name">L.U.N.E.S.</span>
        </span>
        <span className="titlebar-sep" aria-hidden="true" />
        <span className="titlebar-view">{VIEW_TITLES[view]}</span>
        <span className={`titlebar-status ${statusTone}`}>
          <span className="status-dot" aria-hidden="true" />
          {statusLabel}
        </span>
      </div>
      <div className="titlebar-actions">
        {connection.phase === 'demo' ? (
          <span className="badge badge-accent demo-badge">DEMO</span>
        ) : null}
        <button
          type="button"
          className="workdir-btn"
          aria-label="Directorio de trabajo"
          title={
            workdirPath
              ? `Directorio de trabajo: ${workdirPath}\nLas sesiones nuevas trabajan ahí. Clic para cambiarlo.`
              : 'Elegir directorio de trabajo'
          }
          onClick={() => void chooseWorkdir()}
        >
          <Icon name="folder" size={14} />
          <span className="workdir-name">{workdirName}</span>
        </button>
        <button
          type="button"
          className="theme-toggle"
          aria-label="Cambiar tema"
          title={nextTheme === 'dark' ? 'Cambiar a tema oscuro' : 'Cambiar a tema claro'}
          onClick={() => {
            clearThemeOverride();
            document.documentElement.dataset.theme = nextTheme;
            appStore.saveSettings({ theme: nextTheme });
          }}
        >
          <Icon name={resolvedTheme === 'dark' ? 'sun' : 'moon'} size={15} />
        </button>
        <div className="window-controls" role="group" aria-label="Controles de ventana">
          <button
            type="button"
            className="window-btn"
            aria-label="Minimizar"
            title="Minimizar"
            onClick={() => void bridge?.window.minimize()}
          >
            <Icon name="minimize" size={14} />
          </button>
          <button
            type="button"
            className="window-btn"
            aria-label={maximized ? 'Restaurar' : 'Maximizar'}
            title={maximized ? 'Restaurar' : 'Maximizar'}
            onClick={() => void bridge?.window.maximize()}
          >
            <Icon name={maximized ? 'restore' : 'maximize'} size={13} />
          </button>
          <button
            type="button"
            className="window-btn window-btn-close"
            aria-label="Cerrar"
            title="Cerrar"
            onClick={() => void bridge?.window.close()}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      </div>
    </header>
  );
}
