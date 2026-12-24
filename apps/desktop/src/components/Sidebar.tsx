import { appStore, useAppStore } from '../store/app-store';
import { hostOf } from '../lib/format';
import { APP_VERSION } from '../lib/constants';
import { Icon, LunaMark, type IconName } from './Icons';
import { BonsaiMark } from './BonsaiMark';
import type { ViewId } from '../lib/types';

interface NavItem {
  id: ViewId;
  label: string;
  icon: IconName;
}

const NAV: Array<{ group: string; items: NavItem[] }> = [
  {
    group: 'Espacio',
    items: [
      { id: 'chat', label: 'Chat', icon: 'chat' },
      { id: 'sessions', label: 'Sesiones', icon: 'sessions' },
      { id: 'kanban', label: 'Kanban', icon: 'kanban' },
      { id: 'memory', label: 'Memoria', icon: 'memory' },
    ],
  },
  {
    group: 'Sistema',
    items: [
      { id: 'skills', label: 'Skills', icon: 'skills' },
      { id: 'models', label: 'Modelos', icon: 'models' },
      { id: 'permissions', label: 'Permisos', icon: 'permissions' },
      { id: 'settings', label: 'Ajustes', icon: 'settings' },
    ],
  },
];

export const NAV_ORDER: ViewId[] = NAV.flatMap((group) => group.items.map((item) => item.id));

export function Sidebar() {
  const { view, settings, connection, eventStatus } = useAppStore();
  const host = hostOf(settings.serverUrl);
  let shortcut = 0;

  const phaseLabel =
    connection.phase === 'demo'
      ? 'Modo demo'
      : connection.phase === 'online'
        ? 'Servidor local'
        : connection.phase === 'connecting'
          ? 'Conectando…'
          : 'Sin conexión';

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <BonsaiMark size={34} />
        </span>
        <div className="brand-text">
          <span className="brand-name">L.U.N.E.S.</span>
          <span className="brand-sub">Local Neural Execution</span>
        </div>
      </div>

      <nav className="nav" aria-label="Navegación principal">
        {NAV.map((group) => (
          <div className="nav-group" key={group.group}>
            <p className="nav-label">{group.group}</p>
            {group.items.map((item) => {
              shortcut += 1;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-item ${active ? 'is-active' : ''}`.trim()}
                  aria-current={active ? 'page' : undefined}
                  title={`${item.label} · Ctrl+${shortcut}`}
                  onClick={() => appStore.navigate(item.id)}
                >
                  <span className="nav-icon">
                    <Icon name={item.icon} size={18} />
                  </span>
                  <span className="nav-text">{item.label}</span>
                  <span className="nav-shortcut" aria-hidden="true">
                    {shortcut}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="sidebar-foot">
        <button
          type="button"
          className="server-card"
          onClick={() => appStore.navigate('settings')}
          title="Ajustes de conexión"
        >
          <span className={`server-dot phase-${connection.phase}`} aria-hidden="true" />
          <span className="server-card-text">
            <strong>{phaseLabel}</strong>
            <small>{host}</small>
          </span>
          {connection.phase === 'demo' ? (
            <span className="badge badge-accent badge-xs">DEMO</span>
          ) : connection.phase === 'online' && eventStatus === 'open' ? (
            <span className="server-sse" title="Stream de eventos conectado">
              SSE
            </span>
          ) : null}
        </button>
        <div className="sidebar-meta">
          <span>v{APP_VERSION}</span>
          <span className="meta-sep" aria-hidden="true" />
          <span className="meta-luna">
            <LunaMark size={12} /> Luna
          </span>
        </div>
      </div>
    </aside>
  );
}
