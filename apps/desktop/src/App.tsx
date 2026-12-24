import { useEffect, type ComponentType } from 'react';
import { TitleBar } from './components/TitleBar';
import { Sidebar, NAV_ORDER } from './components/Sidebar';
import { SakuraBackground } from './components/SakuraBackground';
import { BonsaiMark } from './components/BonsaiMark';
import { Toasts } from './components/ui';
import { appStore, resolveTheme, useAppStore } from './store/app-store';
import { hostOf } from './lib/format';
import type { ViewId } from './lib/types';
import { ChatView } from './views/ChatView';
import { SessionsView } from './views/SessionsView';
import { KanbanView } from './views/KanbanView';
import { MemoryView } from './views/MemoryView';
import { SkillsView } from './views/SkillsView';
import { ModelsView } from './views/ModelsView';
import { PermissionsView } from './views/PermissionsView';
import { SettingsView } from './views/SettingsView';

const VIEWS: Record<ViewId, ComponentType> = {
  chat: ChatView,
  sessions: SessionsView,
  kanban: KanbanView,
  memory: MemoryView,
  skills: SkillsView,
  models: ModelsView,
  permissions: PermissionsView,
  settings: SettingsView,
};

function BootScreen({ serverUrl }: { serverUrl: string }) {
  return (
    <div className="boot-screen" role="status" aria-live="polite">
      <span className="boot-mark" aria-hidden="true">
        <BonsaiMark size={54} />
      </span>
      <div className="boot-copy">
        <p className="boot-title">Conectando con el servidor local</p>
        <p className="boot-sub">{hostOf(serverUrl)} · si no responde, abriré el modo demo.</p>
      </div>
      <span className="boot-bar" aria-hidden="true">
        <span />
      </span>
    </div>
  );
}

export function App() {
  const { view, settings, toasts, connectedOnce } = useAppStore();

  useEffect(() => {
    void appStore.boot();
  }, []);

  useEffect(() => {
    document.documentElement.dataset.motion = settings.reducedMotion ? 'reduced' : 'full';
  }, [settings.reducedMotion]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = (): void => {
      document.documentElement.dataset.theme = resolveTheme(settings.theme);
    };
    apply();
    if (settings.theme !== 'system') return;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [settings.theme]);

  useEffect(() => {
    window.__lunesNavigate = (next: string) => {
      if (next in VIEWS) appStore.navigate(next as ViewId);
    };
    return () => {
      delete window.__lunesNavigate;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const index = Number(event.key);
      if (Number.isInteger(index) && index >= 1 && index <= NAV_ORDER.length) {
        event.preventDefault();
        appStore.navigate(NAV_ORDER[index - 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const View = VIEWS[view];

  return (
    <div className="app-shell" data-motion={settings.reducedMotion ? 'reduced' : 'full'}>
      <SakuraBackground />
      <TitleBar />
      <div className="app-body">
        <Sidebar />
        <main className="main" id="main" tabIndex={-1}>
          {connectedOnce ? (
            <div className="view-transition" key={view}>
              <View />
            </div>
          ) : (
            <BootScreen serverUrl={settings.serverUrl} />
          )}
        </main>
      </div>
      <Toasts toasts={toasts} onDismiss={(id) => appStore.dismissToast(id)} />
    </div>
  );
}
